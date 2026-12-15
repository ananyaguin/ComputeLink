#!/bin/sh
set -eu

: "${JAVA_UPSTREAM:=coordinator:8080}"
: "${PORT:=80}"
# JAVA_ORIGIN: full origin of the Java service, e.g. https://computelink-java.onrender.com
# (Render free plan: no private network). Defaults to the private host:port in JAVA_UPSTREAM.
: "${JAVA_ORIGIN:=http://$JAVA_UPSTREAM}"
export NGINX_PORT="$PORT"
export JAVA_ORIGIN="${JAVA_ORIGIN%/}"

envsubst '${NGINX_PORT} ${JAVA_ORIGIN}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
