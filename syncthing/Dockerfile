# Syncthing: sincroniza la carpeta Dash (los proyectos del taller y lo que mandas «Al Mac»)
# con tu Mac. El dashboard lo configura por su API: no hace falta abrir su web.
ARG SYNCTHING_VERSION=1.30.0
FROM syncthing/syncthing:${SYNCTHING_VERSION}
COPY dash-entrypoint.sh /bin/dash-entrypoint.sh
RUN chmod 755 /bin/dash-entrypoint.sh
ENTRYPOINT ["/bin/dash-entrypoint.sh"]
