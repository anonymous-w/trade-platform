FROM maven:3.9.11-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -q -DskipTests dependency:go-offline
COPY src ./src
RUN mvn -q package
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* && useradd -u 10001 -m appuser
COPY --from=build /src/target/trade-platform-0.1.0.jar /app/app.jar
USER appuser
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=4s --start-period=30s --retries=5 CMD curl -fsS --max-time 3 http://127.0.0.1:8080/actuator/health > /dev/null || exit 1
ENTRYPOINT ["java","-XX:MaxRAMPercentage=75","-jar","/app/app.jar"]
