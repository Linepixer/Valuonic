# Same major version as the `db` service: pg_dump can't read a newer server, so upgrade both together.
FROM postgres:15-alpine

RUN apk add --no-cache python3 rclone gnupg tzdata

ENV PYTHONUNBUFFERED=1

WORKDIR /app
COPY backup.py .
RUN printf '#!/bin/sh\nexec python3 /app/backup.py "$@"\n' > /usr/local/bin/backup && chmod +x /usr/local/bin/backup

ENTRYPOINT ["backup"]
CMD ["schedule"]
