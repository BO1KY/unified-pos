#!/bin/sh
set -e
# Apply migrations and seed the first-run data, then start the server.
npx prisma migrate deploy
npx prisma db seed || echo "seed step skipped or already applied"
exec "$@"
