# Stage 1 — Compile the application
FROM maven:3.10.2-eclipse-temurin-27 AS build

WORKDIR /app

COPY pom.xml .
RUN mvn -B dependency:resolve

COPY src ./src

# Tests run separately in CI before deployment.
RUN mvn -B -DskipTests package


# Stage 2 — Run the compiled application
FROM eclipse-temurin:21-jre-jammy

WORKDIR /app

COPY --from=build \
    /app/target/library-management-*.jar \
    app.jar

EXPOSE 8080 8081

USER 10001

ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75.0", "-XX:+ExitOnOutOfMemoryError", "-jar", "/app/app.jar"]
