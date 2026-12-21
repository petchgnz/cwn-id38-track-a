FROM python:3.12-alpine

WORKDIR /app

COPY server.py /app/server.py

ENV PYTHONUNBUFFERED=1 \
    PORT=8101 \
    MOCK_ID=mock-ai-0 \
    MOCK_DELAY_MS=200

EXPOSE 8101 8201

CMD ["python3", "/app/server.py"]
