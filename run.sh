#!/bin/bash
# Started by the AWS Lambda Web Adapter (AWS_LAMBDA_EXEC_WRAPPER=/opt/bootstrap).
# Lambda only lets us write under /tmp; .next/cache is a link to /tmp/cache.
mkdir -p /tmp/cache
# Lambda sets HOSTNAME to the sandbox's name; the adapter connects on 127.0.0.1.
export HOSTNAME=0.0.0.0
exec node server.js
