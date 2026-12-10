# Publicar una versión de Rabi

El Setup de GitHub instala Rabi por primera vez. El actualizador usa un paquete NSIS firmado y consulta `latest.json` en la última Release estable del repositorio.

## Preparar los archivos

1. Prueba la app y ejecuta `bun run bump X.Y.Z` para dejar la misma versión en los cuatro archivos del proyecto.
2. Compila el desinstalador con `installer/build.ps1 -Uninstaller`. Pasa esa copia y la **clave pública** a `installer/build-update-config.ps1` para preparar la configuración de `edu612/Rabi`.
3. Compila el paquete NSIS con la configuración generada. Tauri toma la clave privada de `TAURI_SIGNING_PRIVATE_KEY` y su contraseña de `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Guarda ambas fuera del repositorio. Cada versión debe usar la misma clave para que las instalaciones existentes sigan confiando en el canal.
4. Usa el paquete NSIS firmado como `Rabi-Update-x64.exe`. Conserva su `.sig` y usa `installer/build.ps1 -Payload` con ese mismo paquete para crear el Setup que descarga el usuario.

## Publicar y comprobar

Crea una Release borrador con la etiqueta `vX.Y.Z` y sube `Rabi-Setup.exe`, `Rabi-Update-x64.exe`, su `.sig` y `latest.json`. En el manifiesto, `version` lleva el número sin `v` y `platforms.windows-x86_64` contiene la URL del paquete NSIS y el texto de su archivo `.sig`. La URL debe apuntar a los archivos de esa etiqueta.

Revisa los archivos antes de hacer pública la Release. Prueba el Setup en una instalación limpia y actualiza desde la versión anterior conectada al canal. Comprueba que aparece el aviso en el Estante y que se conservan la carpeta de instalación y los ajustes.

[Formato del manifiesto y firma de Tauri](https://v2.tauri.app/es/plugin/updater/)
