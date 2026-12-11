// Smoke test for the judge image in local Docker. It drives the agent the same way the JudgeSlot
// Durable Object does: upload test files by hash, then POST /judge.
//
//   docker build --build-arg PLATFORM=linux/arm64 -t swiftjudge-judge:dev judge
//   docker run -d --rm --name sj-judge --privileged --cgroupns=private -p 18080:8080 swiftjudge-judge:dev
//   node judge/test/smoke.mjs
//   SMOKE=new node judge/test/smoke.mjs   (only interactive, runs and test box queries)
//   docker stop sj-judge
//
// The language commands below match migrations/0004_judging.sql.
import { createHash } from 'node:crypto';

const BASE = process.env.JUDGE_URL ?? 'http://localhost:18080';

const LANGS = {
	c: {
		sourceName: 'main.c',
		compileCmd: ['gcc', '-O2', '-std=gnu17', '-o', 'main', 'main.c', '-lm'],
		runCmd: ['./main'],
		maxProcesses: 1,
		timeFactor: 1,
		memoryFactor: 1
	},
	cpp: {
		sourceName: 'main.cpp',
		compileCmd: ['g++', '-O2', '-std=gnu++20', '-o', 'main', 'main.cpp'],
		runCmd: ['./main'],
		maxProcesses: 1,
		timeFactor: 1,
		memoryFactor: 1
	},
	java: {
		sourceName: 'Main.java',
		compileCmd: ['javac', '-encoding', 'UTF-8', 'Main.java'],
		runCmd: ['java', '-Xss64m', '-Xmx{memory_mb}m', '-XX:+UseSerialGC', '-XX:-UsePerfData', 'Main'],
		maxProcesses: 64,
		timeFactor: 1.5,
		memoryFactor: 2
	},
	python3: {
		sourceName: 'main.py',
		compileCmd: ['python3', '-m', 'py_compile', 'main.py'],
		runCmd: ['python3', 'main.py'],
		maxProcesses: 8,
		timeFactor: 1,
		memoryFactor: 1
	},
	csharp: {
		sourceName: 'main.cs',
		compileCmd: ['sj-csc', 'main.cs'],
		runCmd: ['dotnet', 'main.dll'],
		maxProcesses: 64,
		timeFactor: 1.5,
		memoryFactor: 2
	},
	ruby: {
		sourceName: 'main.rb',
		compileCmd: ['ruby', '-c', 'main.rb'],
		runCmd: ['ruby', 'main.rb'],
		maxProcesses: 8,
		timeFactor: 1,
		memoryFactor: 1
	},
	vb: {
		sourceName: 'main.vb',
		compileCmd: ['sj-vbc', 'main.vb'],
		runCmd: ['dotnet', 'main.dll'],
		maxProcesses: 64,
		timeFactor: 1.5,
		memoryFactor: 2
	},
	kotlin: {
		sourceName: 'Main.kt',
		compileCmd: ['kotlinc', 'Main.kt', '-include-runtime', '-d', 'main.jar'],
		runCmd: ['java', '-Xss64m', '-Xmx{memory_mb}m', '-XX:+UseSerialGC', '-XX:-UsePerfData', '-jar', 'main.jar'],
		maxProcesses: 64,
		timeFactor: 1.5,
		memoryFactor: 2
	}
};

// Each program reads two integers and prints their sum, with a non-ASCII line to check UTF-8.
const SUM = {
	c: '#include <stdio.h>\nint main(){long a,b;scanf("%ld %ld",&a,&b);printf("%ld\\ncafé\\n",a+b);return 0;}',
	cpp: '#include <iostream>\nint main(){long a,b;std::cin>>a>>b;std::cout<<a+b<<"\\ncafé\\n";}',
	java: 'import java.util.*;\npublic class Main{public static void main(String[] x){Scanner s=new Scanner(System.in);long a=s.nextLong(),b=s.nextLong();System.out.println(a+b);System.out.println("café");}}',
	python3: 'a, b = map(int, input().split())\nprint(a + b)\nprint("café")',
	csharp: 'using System;\nclass P{static void Main(){var p=Console.ReadLine().Split(\' \');Console.OutputEncoding=new System.Text.UTF8Encoding(false);Console.WriteLine(long.Parse(p[0])+long.Parse(p[1]));Console.WriteLine("café");}}',
	ruby: 'a, b = gets.split.map(&:to_i)\nputs a + b\nputs "café"',
	vb: 'Module M\n  Sub Main()\n    Dim p = Console.ReadLine().Split(" "c)\n    Console.OutputEncoding = New System.Text.UTF8Encoding(False)\n    Console.WriteLine(CLng(p(0)) + CLng(p(1)))\n    Console.WriteLine("café")\n  End Sub\nEnd Module',
	kotlin: 'fun main() { val (a, b) = readLine()!!.split(" ").map { it.toLong() }\n println(a + b)\n println("café") }'
};

const C_CASES = [
	['wrong answer', '#include <stdio.h>\nint main(){puts("0\\ncafé");}', 'WA'],
	['presentation, held', '#include <stdio.h>\nint main(){long a,b;scanf("%ld %ld",&a,&b);printf("Answer: %ld\\ncafé\\n",a+b);}', 'PE'],
	['compile error', 'int main( {', 'CE'],
	['runtime error', '#include <stdlib.h>\nint main(){abort();}', 'RE'],
	['non-zero exit', 'int main(){return 3;}', 'RE'],
	['infinite loop', 'int main(){volatile long x=0;for(;;)x++;}', 'TLE'],
	['sleeping', '#include <unistd.h>\nint main(){sleep(30);}', 'TLE'],
	['memory', '#include <stdlib.h>\n#include <string.h>\nint main(){for(;;){char*p=malloc(1<<20);if(!p)return 1;memset(p,1,1<<20);}}', 'MLE'],
	['output flood', '#include <stdio.h>\nint main(){for(;;)fputs("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",stdout);}', 'OLE'],
	['fork bomb', '#include <unistd.h>\nint main(){for(;;)fork();}', 'RE|TLE'],
	['network', '#include <stdio.h>\n#include <sys/socket.h>\n#include <netinet/in.h>\n#include <arpa/inet.h>\nint main(){int s=socket(AF_INET,SOCK_STREAM,0);struct sockaddr_in a={0};a.sin_family=AF_INET;a.sin_port=htons(80);inet_pton(AF_INET,"1.1.1.1",&a.sin_addr);if(connect(s,(void*)&a,sizeof a)==0)return 0;return 7;}', 'RE'],
	['big file', '#include <stdio.h>\nint main(){FILE*f=fopen("x","w");for(;;)fputs("yyyyyyyyyyyyyyyyyyyyyyyy",f);}', 'RE'],
	['reads test data dir', '#include <stdio.h>\nint main(){FILE*f=fopen("/data/../work","r");return f?0:9;}', 'RE']
];

const sha = (s) => createHash('sha256').update(s).digest('hex');

async function upload(content) {
	const hash = sha(content);
	const r = await fetch(`${BASE}/files/${hash}`, { method: 'PUT', body: content });
	if (!r.ok) throw new Error(`upload failed: ${r.status} ${await r.text()}`);
	return hash;
}

async function judge(lang, source, tests, extra = {}) {
	const l = LANGS[lang];
	const req = {
		kind: 'standard',
		submission: { sourceName: l.sourceName, source, compileCmd: l.compileCmd, runCmd: l.runCmd, maxProcesses: l.maxProcesses },
		limits: {
			timeMs: Math.round(1000 * l.timeFactor),
			timeMode: 'per_test',
			memoryMb: Math.round(128 * l.memoryFactor),
			baseMemoryMb: 128,
			outputKb: 1024
		},
		comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
		tests,
		keepOutputBytes: 1024,
		...extra
	};
	const started = Date.now();
	const r = await fetch(`${BASE}/judge`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(req)
	});
	const body = await r.json();
	return { ...body, wall: Date.now() - started };
}

async function post(path, req) {
	const started = Date.now();
	const r = await fetch(`${BASE}${path}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(req)
	});
	const text = await r.text();
	if (!r.ok) throw new Error(`${path}: ${r.status} ${text}`);
	return { ...JSON.parse(text), wall: Date.now() - started };
}

const sub = (lang, source) => {
	const l = LANGS[lang];
	return { sourceName: l.sourceName, source, compileCmd: l.compileCmd, runCmd: l.runCmd, maxProcesses: l.maxProcesses };
};
const LIMITS = { timeMs: 1000, timeMode: 'per_test', memoryMb: 256, baseMemoryMb: 256, outputKb: 1024 };

// Guess the number: the input file holds the secret, the interactor answers each guess.
const INTERACTOR = `import sys
secret = int(open(sys.argv[1]).read())
for guesses in range(1, 31):
    line = sys.stdin.readline()
    if not line:
        open(sys.argv[3] + "judgemessage.txt", "w").write("no guess")
        sys.exit(43)
    g = int(line)
    if g == secret:
        print("correct", flush=True)
        sys.exit(42)
    print("higher" if g < secret else "lower", flush=True)
open(sys.argv[3] + "judgemessage.txt", "w").write("too many guesses")
sys.exit(43)
`;
const GUESS = {
	cpp: '#include <iostream>\n#include <string>\nint main(){int lo=1,hi=1000;for(;;){int m=(lo+hi)/2;std::cout<<m<<std::endl;std::string r;std::cin>>r;if(r=="correct")return 0;if(r=="higher")lo=m+1;else hi=m-1;}}',
	python3: 'lo, hi = 1, 1000\nwhile True:\n    m = (lo + hi) // 2\n    print(m, flush=True)\n    r = input()\n    if r == "correct": break\n    if r == "higher": lo = m + 1\n    else: hi = m - 1',
	noflush: '#include <stdio.h>\nint main(){char r[16];printf("500\\n");scanf("%15s",r);return 0;}',
	wrong: '#include <stdio.h>\nint main(){for(;;){printf("1\\n");fflush(stdout);char r[16];if(scanf("%15s",r)!=1)return 0;}}',
	crash: '#include <stdlib.h>\nint main(){abort();}'
};

async function newCases(check, fail) {
	const interactor = {
		sourceName: 'interactor.py',
		sourceHash: await upload(INTERACTOR),
		compileCmd: null,
		runCmd: ['python3', 'interactor.py'],
		maxProcesses: 8
	};
	const secret = [
		{ ord: 1, inputHash: await upload('777\n'), answerHash: await upload('777\n') },
		{ ord: 2, inputHash: await upload('3\n'), answerHash: await upload('3\n') }
	];
	const interactive = (lang, source) =>
		post('/judge', {
			kind: 'interactive',
			submission: sub(lang, GUESS[source] ?? source),
			limits: LIMITS,
			comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
			interactor,
			tests: secret,
			keepOutputBytes: 4096
		});
	check('interactive cpp', await interactive('cpp', 'cpp'), 'AC');
	check('interactive python', await interactive('python3', 'python3'), 'AC');
	const noflush = await interactive('c', 'noflush');
	check('interactive without flush', noflush, 'TLE');
	if (!noflush.tests?.[0]?.message?.includes('flush')) fail('no flush hint: ' + noflush.tests?.[0]?.message);
	const wrong = await interactive('c', 'wrong');
	check('interactive too many guesses', wrong, 'WA');
	if (wrong.tests?.[0]?.message !== 'too many guesses') fail('interactor feedback: ' + wrong.tests?.[0]?.message);
	if (!wrong.tests?.[0]?.transcript?.length) fail('no transcript on a failing interactive test');
	check('interactive crash', await interactive('c', 'crash'), 'RE');

	// Sample runs and custom input: one compile, several inputs.
	const run = await post('/run', {
		kind: 'standard',
		submission: sub('python3', 'import sys\nprint(sum(map(int, sys.stdin.read().split())))\nprint("debug", file=sys.stderr)'),
		limits: LIMITS,
		comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
		inputs: [{ input: '5 6 7' }, { inputHash: await upload('1 2\n'), answerHash: await upload('3\n') }],
		keepOutputBytes: 4096
	});
	const [custom, sample] = run.results ?? [];
	const runOk = custom?.stdout === '18\n' && custom?.stderr.includes('debug') && sample?.verdict === 'AC';
	if (!runOk) fail('run: ' + JSON.stringify(run).slice(0, 1000));
	console.log(`${runOk ? 'ok  ' : 'FAIL'} run custom input and a sample in ${run.wall}ms`);

	const irun = await post('/run', {
		kind: 'interactive',
		submission: sub('python3', GUESS.python3),
		limits: LIMITS,
		comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
		interactor,
		inputs: [{ input: '42\n' }],
		keepOutputBytes: 4096
	});
	const ir = irun.results?.[0];
	const irOk = ir && ir.verdict === '' && ir.transcript?.at(-1)?.text === 'correct\n';
	if (!irOk) fail('interactive run: ' + JSON.stringify(irun).slice(0, 1000));
	console.log(`${irOk ? 'ok  ' : 'FAIL'} interactive custom input shows the exchange in ${irun.wall}ms`);

	// A test box query: the hidden program reverses each line.
	const hidden = {
		sourceName: 'main.c',
		sourceHash: await upload('#include <stdio.h>\n#include <string.h>\nint main(){char s[256];while(fgets(s,256,stdin)){int n=strcspn(s,"\\n");for(int i=n-1;i>=0;i--)putchar(s[i]);putchar(10);}}'),
		compileCmd: LANGS.c.compileCmd,
		runCmd: LANGS.c.runCmd,
		maxProcesses: 1
	};
	const q = await post('/run', {
		kind: 'testbox',
		submission: { sourceName: 'x', runCmd: ['x'], compileCmd: null, maxProcesses: 1 },
		program: hidden,
		limits: LIMITS,
		comparison: { lenientWhitespace: true, floatAbs: null, floatRel: null },
		inputs: [{ input: 'hello\nabc\n' }],
		keepOutputBytes: 4096
	});
	const qOk = q.results?.[0]?.stdout === 'olleh\ncba\n';
	if (!qOk) fail('test box: ' + JSON.stringify(q).slice(0, 1000));
	console.log(`${qOk ? 'ok  ' : 'FAIL'} test box query in ${q.wall}ms`);
}

async function main() {
	for (let i = 0; i < 60; i++) {
		try {
			if ((await fetch(`${BASE}/health`)).ok) break;
		} catch {
			await new Promise((r) => setTimeout(r, 500));
		}
	}
	const tests = [
		{ ord: 1, inputHash: await upload('1 2\n'), answerHash: await upload('3\ncafé\n') },
		{ ord: 2, inputHash: await upload('40 2\n'), answerHash: await upload('42\ncafé\n') }
	];
	let failed = 0;
	const check = (name, res, want) => {
		const ok = want.split('|').includes(res.verdict);
		if (!ok) failed++;
		const detail = res.tests?.map((t) => `${t.verdict} ${t.timeMs}ms ${t.memoryKb}KB`).join(', ');
		console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${res.verdict} (want ${want}) in ${res.wall}ms. ${detail ?? ''}`);
		if (!ok) console.log(JSON.stringify(res, null, 1).slice(0, 3000));
	};
	const fail = (msg) => {
		failed++;
		console.log('FAIL', msg);
	};

	await newCases(check, fail);
	if (process.env.SMOKE === 'new') {
		console.log(failed ? `${failed} failed` : 'all passed');
		process.exit(failed ? 1 : 0);
	}

	for (const lang of Object.keys(LANGS)) {
		check(`${lang} sum`, await judge(lang, SUM[lang], tests), 'AC');
	}
	for (const [name, source, want] of C_CASES) {
		const res = await judge('c', source, tests);
		check(`c ${name}`, res, want);
		if (name === 'presentation, held' && !res.forceHold) {
			failed++;
			console.log('FAIL presentation error should force a hold');
		}
	}
	check('java heap', await judge('java', 'public class Main{public static void main(String[] a){java.util.List<long[]> l=new java.util.ArrayList<>();for(;;)l.add(new long[1<<20]);}}', tests), 'MLE');
	check('python memory', await judge('python3', 'x = []\nwhile True: x.append(bytearray(1 << 20))', tests), 'MLE');

	// A Kattis output validator in Python that accepts any two lines whose first is the sum.
	const checker = await upload(
		'import sys\nf = open(sys.argv[2]).read().split()\nt = sys.stdin.read().split()\nif t[:1] == f[:1]:\n    sys.exit(42)\nopen(sys.argv[3] + "judgemessage.txt", "w").write("first line wrong")\nsys.exit(43)\n'
	);
	const withChecker = {
		checker: { sourceName: 'check.py', sourceHash: checker, compileCmd: null, runCmd: ['python3', 'check.py'], maxProcesses: 8 }
	};
	check('checker accepts', await judge('c', '#include <stdio.h>\nint main(){long a,b;scanf("%ld %ld",&a,&b);printf("%ld anything\\n",a+b);}', tests, withChecker), 'AC');
	const rejected = await judge('c', '#include <stdio.h>\nint main(){puts("7");}', tests, withChecker);
	check('checker rejects', rejected, 'WA');
	if (rejected.tests?.[0]?.message !== 'first line wrong') {
		failed++;
		console.log('FAIL checker feedback missing:', rejected.tests?.[0]?.message);
	}

	// Timing: one CPU second of work, ten times.
	const bench = '#include <stdio.h>\nint main(){volatile unsigned long x=0;for(unsigned long i=0;i<400000000UL;i++)x+=i;printf("3\\ncafé\\n");}';
	const times = [];
	for (let i = 0; i < 5; i++) {
		const r = await judge('c', bench, [tests[0]], { limits: { timeMs: 5000, timeMode: 'per_test', memoryMb: 64, baseMemoryMb: 64, outputKb: 64 } });
		times.push(r.tests?.[0]?.timeMs);
	}
	console.log('bench CPU ms:', times.join(', '));

	console.log(failed ? `${failed} failed` : 'all passed');
	process.exit(failed ? 1 : 0);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
