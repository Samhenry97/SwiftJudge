# SwiftJudge judge image (PLAN.md section 4): isolate, the Go judge agent and every toolchain.
#
# Cloudflare runs linux/amd64. On Apple Silicon, build with --build-arg PLATFORM=linux/arm64 for
# local tests, because Rosetta doesn't support the clone3 call isolate needs.
#
# Language commands in the languages table call the tools installed here. If you change a version
# or a path, update the languages table in a migration too.
ARG PLATFORM=linux/amd64

FROM --platform=$PLATFORM debian:trixie-slim AS isolate
ARG ISOLATE_REF=v2.7
RUN apt-get update \
	&& apt-get install -y --no-install-recommends gcc libc6-dev make pkg-config libcap-dev libseccomp-dev libsystemd-dev git ca-certificates
RUN git clone --depth 1 --branch "$ISOLATE_REF" https://github.com/ioi/isolate /src/isolate
WORKDIR /src/isolate
RUN git rev-parse --short HEAD > /src/isolate-commit \
	&& make isolate \
	&& (make default.cf || sed -e 's|@BOXDIR@|/var/local/lib/isolate|' default.cf.in > default.cf)

# The agent builds on the host's own platform and cross-compiles for the target. Go crashes under
# Docker's amd64 emulation on Apple Silicon (fatal error: lfstack.push), so it must not run there.
FROM --platform=$BUILDPLATFORM golang:1.24 AS agent
ARG PLATFORM
WORKDIR /src
COPY agent/ .
RUN go test ./... \
	&& CGO_ENABLED=0 GOOS=linux GOARCH="${PLATFORM#linux/}" \
		go build -trimpath -ldflags='-s -w' -o /judge-agent .

FROM --platform=$PLATFORM debian:trixie-slim
ARG KOTLIN_VERSION=2.5.0
ARG DOTNET_CHANNEL=10.0
ENV DEBIAN_FRONTEND=noninteractive \
	DOTNET_ROOT=/usr/local/dotnet \
	DOTNET_CLI_TELEMETRY_OPTOUT=1 \
	DOTNET_NOLOGO=1

RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		gcc g++ libc6-dev python3 ruby openjdk-21-jdk-headless \
		libcap2 libseccomp2 libicu76 libssl3t64 zlib1g ca-certificates curl unzip \
	&& rm -rf /var/lib/apt/lists/*

# Kotlin from JetBrains, since Debian's is years old. Under /usr, because boxes only see /usr, /bin,
# /lib and /etc.
RUN curl -fsSL -o /tmp/kotlin.zip "https://github.com/JetBrains/kotlin/releases/download/v${KOTLIN_VERSION}/kotlin-compiler-${KOTLIN_VERSION}.zip" \
	&& unzip -q /tmp/kotlin.zip -d /usr/local \
	&& rm /tmp/kotlin.zip \
	&& ln -s /usr/local/kotlinc/bin/kotlinc /usr/local/bin/kotlinc

# .NET SDK for C# and Visual Basic. Mono's VB compiler is gone from Debian, so both use Roslyn.
RUN curl -fsSL -o /tmp/dotnet-install.sh https://dot.net/v1/dotnet-install.sh \
	&& bash /tmp/dotnet-install.sh --channel "$DOTNET_CHANNEL" --install-dir "$DOTNET_ROOT" --no-path \
	&& rm /tmp/dotnet-install.sh \
	&& ln -s "$DOTNET_ROOT/dotnet" /usr/local/bin/dotnet \
	&& rm -rf "$DOTNET_ROOT/sdk-manifests" /root/.dotnet /root/.nuget

COPY bin/ /usr/local/bin/
RUN chmod 755 /usr/local/bin/sj-* && /usr/local/bin/sj-dotnet-setup

COPY --from=isolate /src/isolate/isolate /usr/local/bin/isolate
COPY --from=isolate /src/isolate/default.cf /usr/local/etc/isolate
COPY --from=isolate /src/isolate-commit /usr/local/etc/isolate-commit
# No systemd in here, so point isolate at a cgroup the entrypoint sets up itself.
RUN chmod 4755 /usr/local/bin/isolate \
	&& sed -i -e 's|^cg_root.*|cg_root = /sys/fs/cgroup/isolate|' -e '/^subid_user/d' -e '/^first_uid/d' -e '/^first_gid/d' -e '/^num_boxes/d' /usr/local/etc/isolate \
	&& printf 'first_uid = 60000\nfirst_gid = 60000\nnum_boxes = 4\n' >> /usr/local/etc/isolate \
	&& mkdir -p /var/local/lib/isolate /run/isolate/locks /var/judge \
	&& chmod 700 /var/local/lib/isolate

COPY --from=agent /judge-agent /usr/local/bin/judge-agent
COPY entrypoint.sh /usr/local/lib/sj/entrypoint.sh
RUN sj-versions > /usr/local/lib/sj/versions.txt && cat /usr/local/lib/sj/versions.txt

EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/usr/local/lib/sj/entrypoint.sh"]
