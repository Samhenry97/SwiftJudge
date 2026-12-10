# Judge container for the spike: isolate built from source, plus GCC and Python.
# Cloudflare runs linux/amd64 only. Local tests on Apple Silicon can pass
# --build-arg PLATFORM=linux/arm64, because Rosetta doesn't support the clone3 call isolate needs.
ARG PLATFORM=linux/amd64
FROM --platform=$PLATFORM debian:trixie-slim AS build
RUN apt-get update \
	&& apt-get install -y --no-install-recommends gcc libc6-dev make pkg-config libcap-dev libseccomp-dev libsystemd-dev git ca-certificates
RUN git clone --depth 1 https://github.com/ioi/isolate /src/isolate
WORKDIR /src/isolate
RUN git rev-parse --short HEAD > /src/isolate-commit \
	&& make isolate \
	&& (make default.cf || sed -e 's|@BOXDIR@|/var/local/lib/isolate|' default.cf.in > default.cf)

FROM --platform=$PLATFORM debian:trixie-slim
RUN apt-get update \
	&& apt-get install -y --no-install-recommends gcc libc6-dev python3 libcap2 libseccomp2 util-linux procps \
	&& rm -rf /var/lib/apt/lists/*
COPY --from=build /src/isolate/isolate /usr/local/bin/isolate
COPY --from=build /src/isolate/default.cf /usr/local/etc/isolate
COPY --from=build /src/isolate-commit /usr/local/etc/isolate-commit
# No systemd in here, so point isolate at a cgroup the entrypoint sets up itself.
RUN chmod 4755 /usr/local/bin/isolate \
	&& sed -i -e 's|^cg_root.*|cg_root = /sys/fs/cgroup/isolate|' -e '/^subid_user/d' /usr/local/etc/isolate \
	&& printf 'first_uid = 60000\nfirst_gid = 60000\nnum_boxes = 100\n' >> /usr/local/etc/isolate \
	&& mkdir -p /var/local/lib/isolate /run/isolate/locks \
	&& chmod 700 /var/local/lib/isolate
COPY agent.py entrypoint.sh /agent/
EXPOSE 8080
ENTRYPOINT ["/bin/sh", "/agent/entrypoint.sh"]
