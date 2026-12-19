FROM rust:slim-bookworm AS build
WORKDIR /app/backend
COPY backend/Cargo.toml backend/Cargo.lock ./
COPY backend/src ./src
COPY backend/migrations ./migrations
COPY shared /app/shared
COPY package.json /app/package.json
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=build /app/backend/target/release/radar /usr/local/bin/radar
USER 65532:65532
EXPOSE 3100
ENTRYPOINT ["/usr/local/bin/radar"]
