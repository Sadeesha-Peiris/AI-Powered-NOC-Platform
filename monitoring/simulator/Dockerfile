# Simulated SNMP v2c network device (snmpsim). Community "public", UDP port 1161.
# Python 3.11: snmpsim's "deviation" option uses float randrange, which 3.12 rejects.
FROM python:3.11-slim
RUN pip install --no-cache-dir "snmpsim==1.2.2" pysmi && useradd --system --uid 10001 snmp
USER snmp
EXPOSE 1161/udp
ENTRYPOINT ["snmpsim-command-responder", "--data-dir=/data", "--agent-udpv4-endpoint=0.0.0.0:1161"]
