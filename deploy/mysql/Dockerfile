# Thin wrapper so Render can run MySQL 8.4 as a private Docker service with a persistent disk.
FROM mysql:8.4
# Defaults overridden by Render env vars. Do not bake secrets into the image.
ENV MYSQL_DATABASE=computelink_db
EXPOSE 3306
