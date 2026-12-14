FROM eclipse-temurin:21-jdk-jammy AS build
WORKDIR /src
COPY . .
RUN ./mvnw -q -DskipTests package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /var/computelink/assets
ENV COMPUTELINK_ASSET_DIR=/var/computelink/assets
ENV PORT=8080
EXPOSE 8080
COPY --from=build /src/target/computelink-0.1.0.jar app.jar
# Render sets PORT; Spring reads server.port from PORT via application.yml.
ENTRYPOINT ["sh", "-c", "exec java -XX:MaxRAMPercentage=75.0 -jar /app/app.jar"]
