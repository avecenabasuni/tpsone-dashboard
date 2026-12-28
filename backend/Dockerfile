FROM rust:slim-bookworm AS source
WORKDIR /app/backend
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
COPY backend/migrations ./migrations
COPY shared /app/shared
COPY package.json /app/package.json

FROM source AS trial-build
# Keep the first build manageable on a small VM. Only the app leaves this stage.
RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/app/backend/target,sharing=locked \
    CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0 cargo build --locked -j 4 --features trial && \
    cp target/debug/radar /tmp/radar

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS trial
COPY --from=trial-build /tmp/radar /usr/local/bin/radar
USER 65532:65532
EXPOSE 3100
ENTRYPOINT ["/usr/local/bin/radar"]

FROM source AS build
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=build /app/backend/target/release/radar /usr/local/bin/radar
USER 65532:65532
EXPOSE 3100
ENTRYPOINT ["/usr/local/bin/radar"]
