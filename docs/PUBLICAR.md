# Publicar una versión de Rabi

`Rabi.exe` sirve para instalar por primera vez y para actualizar desde la aplicación. Contiene los instaladores NSIS para el usuario actual y para Archivos de programa. El actualizador conserva el ámbito y la ruta de la instalación existente.

1. Guarda las novedades en `releases/X.Y.Z/en.md` y, si tienes la traducción, en `releases/X.Y.Z/es.md`. Rabi incluye estos archivos en el ejecutable para mostrarlos sin conexión en **Configuración → Acerca de**. Prueba la app y ejecuta `bun run bump X.Y.Z`. Genera el desinstalador con `installer/build.ps1 -Uninstaller`.
2. Prepara dos configuraciones con `installer/build-update-config.ps1` y la misma clave pública del canal. Usa `-InstallScope currentUser` y `-InstallScope perMachine`. Compila y guarda cada paquete NSIS antes de generar el siguiente.
3. Ejecuta `installer/build.ps1 -Payload <paquete-del-usuario> -MachinePayload <paquete-del-equipo> -Output <carpeta>/Rabi.exe`. Firma este ejecutable con el firmador de Tauri y `--app-version X.Y.Z`. Guarda la clave privada fuera del repositorio.
4. En `latest.json`, indica la versión y copia el Markdown de `releases/X.Y.Z/es.md` (o `en.md` si solo está en inglés) en `notes`. Usa el mismo texto en la publicación de GitHub. En `platforms.windows-x86_64`, enlaza el `Rabi.exe` de la versión y copia su firma en `signature`. La publicación estable contiene `Rabi.exe` y `latest.json`.
5. Verifica la firma, prueba la instalación en una carpeta nueva y prueba una actualización desde la versión anterior. Después de publicar, comprueba las dos descargas en `releases/latest/download/`.

[Firma y actualizador de Tauri](https://v2.tauri.app/es/plugin/updater/)
