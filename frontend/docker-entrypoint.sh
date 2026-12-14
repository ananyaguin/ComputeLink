#!/bin/sh
set -eu

: "${JAVA_UPSTREAM:=coordinator:8080}"
: "${PORT:=80}"
export NGINX_PORT="$PORT"
export JAVA_UPSTREAM

envsubst '${NGINX_PORT} ${JAVA_UPSTREAM}' \
  < /etc/nginx/templates/default.conf.template \
  > /etc/nginx/conf.d/default.conf

exec nginx -g 'daemon off;'
