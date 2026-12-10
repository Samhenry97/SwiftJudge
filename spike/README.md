# Containers spike

Checks whether judging can run in Cloudflare Containers (PLAN.md section 18, step 1). Done on 2026-12-10: see [RESULTS.md](RESULTS.md). The Worker, container application and image were all deleted afterwards. The code stays as a reference for the real judge agent.

To run it again, `.spike.env` needs `SPIKE_URL` (the workers.dev URL from the deploy) and `SPIKE_TOKEN` (any long random string, also set as the Worker secret). Tear everything down again afterwards.

## What's here

- `src/index.ts`: the Worker. One Durable Object per allowed size (`standard-1` and `standard-2`), each owning one container.
- `container/`: Debian image with isolate built from source, GCC and Python. `entrypoint.sh` sets up the cgroups isolate needs, and `agent.py` runs code on request.
- `tests/`: small programs that each try to break one limit.
- `run.mjs`: runs the tests against the deployed Worker and saves results to `results/`.

## Cost guards

- At most two containers can ever exist, one per size. Instance counts can't be capped in config under this scheduling policy, so the cap is in the Worker code.
- Every request needs the token in `.spike.env`. Without it, the Worker answers 404.
- Containers stop 2 minutes after their last request, and `run.mjs` stops them after each command.
- Setting `SPIKE_ENABLED` to `"false"` and deploying turns everything off.

## Running it

Needs a Docker engine (OrbStack) running.

```sh
pnpm install
pnpm deploy                                   # builds the image and deploys
npx wrangler secret put SPIKE_TOKEN           # paste SPIKE_TOKEN from .spike.env
# put the workers.dev URL from the deploy output in .spike.env
node run.mjs probe                            # start here
node run.mjs all
```

## Teardown

```sh
node run.mjs stop all
npx wrangler containers list                  # note the application ID
npx wrangler containers delete <ID>
npx wrangler containers images list
npx wrangler containers images delete <IMAGE>:<TAG>
npx wrangler delete
```
