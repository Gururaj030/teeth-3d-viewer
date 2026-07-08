# DentaView — 3D Teeth Scan Viewer & Editor

A Spring Boot web application to **upload 3D dental scans, view them from any angle, and select & move individual teeth**.

![Formats](https://img.shields.io/badge/formats-STL%20%7C%20OBJ%20%7C%20PLY%20%7C%20glTF-39d0c4)

## Features

- **Upload** dental scans (drag & drop or browse) — `STL`, `OBJ`, `PLY`, `glTF/GLB`, up to 150 MB.
- **3D viewer** (Three.js) with orbit/zoom/pan and one-click preset angles (front, back, left, right, top, bottom).
- **Select & edit teeth** — on multi-object models each tooth is pickable; click to select and use the on-model gizmo to **move / rotate / scale** it (keys `W` / `E` / `R`, `Esc` to deselect, plus *Reset teeth*).
- **Gallery** of past uploads persisted in an H2 database; files stored on disk.
- Wireframe toggle, toast notifications, and a modern glass UI.

## Tech stack

- **Backend:** Spring Boot 3.4.2, Java 17, Spring Web + Data JPA, H2 (file-based).
- **Frontend:** static HTML/CSS/JS served by Spring Boot, [Three.js](https://threejs.org) via CDN import-map (no Node build step).

## Running

Requires JDK 17. (On macOS with Homebrew: `export JAVA_HOME=/opt/homebrew/opt/openjdk@17`.)

```bash
./mvnw spring-boot:run
```

Then open <http://localhost:8080>.

## Sample models

The [`samples/`](samples) folder contains generated test arches:

| File | Description |
|------|-------------|
| `lower-jaw.stl` / `upper-jaw.stl` | Clean full dental arches (single mesh) |
| `lower-jaw-realistic.stl` / `upper-jaw-realistic.stl` | Arches with faults (missing tooth, cavity, chip, crowding, wear) |
| `lower-jaw-selectable.obj` / `upper-jaw-selectable.obj` | **Multi-object** arches — each tooth is a separate, selectable mesh |
| `human-lower-jaw-selectable.obj` / `human-upper-jaw-selectable.obj` | **Real patient scans**, per-tooth segmented (from the [Teeth3DS+](https://crns-smartvision.github.io/teeth3ds/) research dataset, CC BY-SA) — each tooth is a separate, selectable mesh named by FDI position |
| `upper-jaw-scan.stl` / `lower-jaw-scan.stl` | Real patient scans, single fused mesh (no per-tooth split) |
| `sample-tooth.stl` | Single tooth |

> Per-tooth selection requires a multi-object model (the `.obj` files or a glTF with separate meshes). Single-mesh `.stl` files select as one object.

## API

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/scans` | Upload a scan (multipart `file`) |
| `GET` | `/api/scans` | List uploaded scans |
| `GET` | `/api/scans/{id}/file` | Stream the raw model bytes |
| `DELETE` | `/api/scans/{id}` | Delete a scan |

## Configuration

`src/main/resources/application.properties`:

- `storage.location` — where uploaded files are written (default `./data/uploads`).
- `spring.servlet.multipart.max-file-size` — upload size limit (default 150 MB).
