# Publicar una versión de Rabi

El Setup de GitHub instala Rabi por primera vez. El actualizador usa un paquete NSIS firmado y consulta `latest.json` en la última Release estable del repositorio.

## Preparar los archivos

1. Prueba la app y ejecuta `bun run bump X.Y.Z` para dejar la misma versión en los cuatro archivos del proyecto.
2. Compila el desinstalador con `installer/build.ps1 -Uninstaller`. Pasa esa copia y la **clave pública** a `installer/build-update-config.ps1` para preparar la configuración de `edu612/Rabi`.
3. Compila el paquete NSIS con la configuración generada. Tauri toma la clave privada de `TAURI_SIGNING_PRIVATE_KEY` y su contraseña de `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Guarda ambas fuera del repositorio. Cada versión debe usar la misma clave para que las instalaciones existentes sigan confiando en el canal.
4. Conserva el paquete NSIS firmado y su archivo `.sig`. Usa `installer/build.ps1 -Payload` con ese paquete para crear el instalador `Rabi.exe` de la versión estable.

## Publicar y comprobar

1. Publica el paquete NSIS con el nombre `Rabi.exe` en una versión preliminar con la etiqueta `updater-vX.Y.Z`. Usa el mismo commit que la versión estable y comprueba que el paquete se pueda descargar y su firma sea válida.
2. Crea la Release estable con la etiqueta `vX.Y.Z` y adjunta el instalador para usuarios como `Rabi.exe`, junto con `latest.json`. En el manifiesto, `version` lleva el número sin `v`. En `platforms.windows-x86_64`, pon la URL del paquete NSIS de `updater-vX.Y.Z` y copia el contenido de su archivo `.sig` en `signature`.
3. Publica la Release estable y comprueba que tanto la descarga de `Rabi.exe` como la de `latest.json` funcionen desde `releases/latest/download/`.

Revisa los archivos antes de hacer pública la Release. Prueba el Setup en una instalación limpia y actualiza desde la versión anterior conectada al canal. Comprueba que aparece el aviso en el Estante y que se conservan la carpeta de instalación y los ajustes.

[Formato del manifiesto y firma de Tauri](https://v2.tauri.app/es/plugin/updater/)
