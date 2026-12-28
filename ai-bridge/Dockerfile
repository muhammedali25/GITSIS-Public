FROM python:3.12.8-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt ./
RUN pip install -r requirements.txt
COPY api_server.py config.py ./
RUN chmod a+r,go-w api_server.py config.py
RUN useradd --system --uid 10001 --no-create-home bridge
USER bridge
RUN test -r api_server.py && test -r config.py
EXPOSE 8008
CMD ["python", "api_server.py"]
