
# Seguimiento de Ciclo (PWA)

Aplicación web progresiva (local-first) para el seguimiento del ciclo menstrual.
Los datos se almacenan únicamente en el dispositivo mediante IndexedDB.

## Stack
- HTML5 + JavaScript (ES Modules)
- Tailwind CSS (CLI)
- Service Worker + Web App Manifest
- Almacenamiento local: IndexedDB

## Desarrollo local
1. Instalar dependencias:
   `npm install`
2. Compilar Tailwind en modo observación:
   `npm run dev`
3. Servir la carpeta con un servidor local estático (ej. Live Server en VS Code).

## Despliegue
Automático vía GitHub Actions hacia GitHub Pages al hacer push a `main`.
