# Brisalia a pie de calle

La prueba de las 22:04 muestra el cambio de iluminación en la piedra de la casa taller. La mediana de la zona en sombra pasó de **43 a 29 sobre 255**. En el paño contiguo al farol pasó de **199 a 198**. El alero, el tronco y los huecos de ventana conservan sombras profundas. La fuente del farol, su alcance y su color son los del juego. [Comparación visual](comparacion-calle.jpg) · [Iluminación ambiente más alta](luna/relleno-uniforme.png) · [Noche actual a tamaño completo](luna/after/sendero-2204.png)

Al mirar hacia la plaza de día, el cielo azul separa las copas doradas de la ladera. Se ven cambios de orientación en las hojas, tierra con hojarasca debajo de los cerezos y flores entre el pasto junto a los caminos. Los tejados de algunos edificios y las pendientes desnudas todavía tienen una silueta más simple que la imagen objetivo. [Paseo con la interfaz del juego](cruce/after/paseo.png) · [El mismo paseo a las 22:04](luna/after/paseo-2204.png)

## Capturas comparables

En cada una de las siete parejas se fijaron jugador, cámara, objetivo, hora, estación, clima, calidad y resolución. Las referencias diurnas corresponden a la pasada anterior al cambio de luz y materiales. En la pareja de las 22:04, la referencia es la toma inmediatamente anterior al primer ajuste lunar. La primera fila de la lámina permite comparar directamente el ensayo de mayor luz ambiente con el ajuste final. Fauna, animaciones y viento siguen su curso en cada toma.

| Escena | Referencia | Resultado a 1920 × 1080 |
|---|---|---|
| Casa taller, 12:45 | [Antes](calle/before/casa-dia.png) | [Después](calle/after/casa-dia.png) |
| Panorámica, 12:45 | [Antes](calle/before/panorama.png) | [Después](calle/after/panorama.png) |
| Casa con lluvia, 12:45 | [Antes](calle/before/casa-lluvia.png) | [Después](calle/after/casa-lluvia.png) |
| Casa, medianoche | [Antes](calle/before/casa-noche.png) | [Después](calle/after/casa-noche.png) |
| Cruce despejado, 12:45 | [Antes](cruce/before/cruce-mediodia.png) | [Después](cruce/after/cruce-mediodia.png) |
| Cruce con nubes, 16:00 | [Antes](cruce/before/cruce-tarde.png) | [Después](cruce/after/cruce-tarde.png) |
| Entrada con farol, 22:04 | [Antes](luna/before/sendero-2204.png) | [Después](luna/after/sendero-2204.png) |

## Sistemas y controles artísticos

| Sistema | Cambios y archivos principales |
|---|---|
| Luz de día y cielo | La trayectoria del sol inclina las sombras al mediodía. El relleno del cielo varía entre despejado y cubierto. El tono cálido se concentra hacia el sol bajo, y el color del horizonte coincide con la niebla. Se bajaron seis masas del conjunto de nubes de buen tiempo. [Reloj y trayectoria](../../src/world/climate/ClimateModel.ts) · [Luz](../../src/world/climate/EnvironmentSystem.ts) · [Cielo](../../src/world/climate/SkyDome.ts) · [Nubes](../../src/world/climate/CloudPieces.ts) |
| Luz de noche | La intensidad lunar máxima es 0,24. La hemisférica parte de un factor de 0,37 en el horizonte y conserva el 13 % de ese valor en plena noche, antes del ajuste meteorológico. Las caras orientadas hacia la luna reciben luz fría, mientras el derrame local de los faroles ilumina la piedra y el suelo en ámbar. La oclusión de contacto y la cobertura de copa atenúan la luz lunar sobre el terreno. [Luz exterior](../../src/world/climate/EnvironmentSystem.ts) · [Terreno y camino](../../src/world/materials/OutdoorGroundLight.ts) |
| Otoño y sombra proyectada | Las normales de las hojas siguen el volumen de la copa. La altura, el borde y el grupo de hojas regulan el ocre interior y el dorado exterior. De noche también se atenúa el pigmento interior. El frustum solar de Brisalia cubre 104 unidades. La misma textura de 1024² atiende al personaje y a los emisores locales, con un máximo de dos edificios y cuatro árboles. [Follaje](../../src/world/AuraliaFoliageWind.ts) · [Sombras de personajes](../../src/game/CharacterShadows.ts) · [Selección](../../src/world/SceneryShadows.ts) · [Conexión con el mundo](../../src/game/WorldView.ts) |
| Pasto y flores | Cada tira ancha del GLB dibuja una hoja central y dos laterales más cortas mediante coordenadas propias. Las cinco copias locales varían en apertura y altura. Las UV de origen se conservan y el atlas distante utiliza el mismo recorte. Las alturas van del 15 al 45 % de Santi según variante. En la banquina aparecen grupos de flores y arbustos existentes, con límites por sector. [Forma y nervadura](../../src/world/grass/GrassClumpGeometry.ts) · [Distribución](../../src/world/grass/GrassPatchData.ts) · [Viento](../../src/world/grass/GrassWindPlugin.ts) · [LOD](../../src/world/grass/GrassPatchStream.ts) · [Horneador](../../scripts/bake-grass-sprites.ts) · [Vegetación](../../src/world/vegetationData.ts) · [Streaming](../../src/world/VegetationSystem.ts) |
| Terreno y caminos | Una máscara R8 de 384 × 224 dibujada a partir de las copas plantadas mezcla la capa existente de suelo forestal y la sombra ambiental. Se actualiza al editar esos árboles. El material de biomas la lee por vértice. El camino reduce el contraste entre junta y piedra y conserva la respuesta a la lluvia. El material de compatibilidad comparte pigmento y luz. La hojarasca localizada se limita al material de biomas. [Cobertura](../../src/world/materials/VillageCanopyFloor.ts) · [Terreno](../../src/world/materials/TerrainBiomeMaterial.ts) · [Compatibilidad](../../src/world/materials/TerrainMaterialV2.ts) · [Camino](../../src/world/materials/VillageRoadMaterial.ts) · [Edición](../../src/world/editor/AuthoredAssets.ts) |
| Arquitectura | La posición real del tejado regula la sombra del alero. La altura de la pared y las juntas de su mapa regulan la pátina del zócalo. Se ajustaron roble, vidrio y estuco sobre los mapas existentes. El detalle menor de fachada sale de la imagen a 95, 140 o 195 unidades según el tipo. Los volúmenes principales se siguen dibujando. [Acabados](../../src/world/materials/VillageWallFinish.ts) · [Edificios y LOD](../../src/world/BrisaliaVillage.ts) |

## Rendimiento

Intel Core i7-8700K, GeForce RTX 3090, Chrome 158 headless, Windows, ANGLE D3D11 y WebGL 2. Perfil **Equilibrada**, DPR 1, 1920 × 1080 y tope de **60 FPS**. Cada valor resume diez segundos después de asentar las colas de carga. Se registró una corrida por condición y versión en esta máquina. Los FPS son el inverso del intervalo medio de cuadro. P95 y P99 usan el rango más próximo. Los tiempos de CPU y GPU pueden solaparse.

| Vista | Cuadros | FPS | P95 / P99 antes (ms) | P95 / P99 después (ms) | CPU actualización (ms) | CPU render (ms) | GPU (ms) | Dibujos/cuadro |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Casa taller, 12:45 | 599 → 600 | 60,0 → 60,0 | 20,9 / 21,1 | 20,9 / 21,0 | 4,08 → 3,98 | 9,31 → 8,71 | 7,24 → 6,54 | 291 → 290 |
| Panorámica, 12:45 | 562 → 582 | 56,2 → 58,2 | 25,8 / 30,7 | 22,0 / 31,8 | 1,06 → 1,04 | 12,68 → 12,04 | 9,11 → 8,78 | 323 → 317 |
| Casa con lluvia, 12:45 | 586 → 600 | 58,6 → 60,0 | 22,2 / 25,3 | 21,0 / 21,7 | 1,05 → 0,94 | 9,73 → 9,15 | 8,15 → 7,57 | 294 → 293 |
| Casa, medianoche | 583 → 599 | 58,3 → 60,0 | 21,6 / 25,0 | 21,0 / 22,6 | 1,03 → 0,93 | 9,84 → 8,76 | 8,17 → 7,57 | 273 → 271 |
| Cruce despejado, 12:45 | 484 → 508 | 48,4 → 50,9 | 24,6 / 30,6 | 24,5 / 28,9 | 7,65 → 7,26 | 12,56 → 11,93 | 10,33 → 9,46 | 475 → 435 |
| Cruce con nubes, 16:00 | 597 → 584 | 59,7 → 58,6 | 20,7 / 25,9 | 22,1 / 30,0 | 3,36 → 3,30 | 12,47 → 12,06 | 8,39 → 7,58 | 475 → 435 |
| Entrada con farol, 22:04 | 568 → 597 | 56,8 → 59,7 | 24,8 / 29,6 | 21,0 / 24,7 | 5,61 → 4,85 | 10,70 → 8,92 | 6,42 → 6,31 | 281 → 281 |

| Vista | Triángulos (millones/cuadro) | Mallas | Geometrías | Texturas | Materiales | Heap JS (MiB) | Datos por cuadro |
|---|---:|---:|---:|---:|---:|---:|---|
| Casa taller, 12:45 | 2,65 → 2,75 | 1730 → 1730 | 1489 → 1489 | 286 → 287 | 637 → 637 | 829 → 1060 | [Antes](calle/before/casa-dia.json) · [Después](calle/after/casa-dia.json) |
| Panorámica, 12:45 | 2,71 → 2,79 | 1730 → 1730 | 1489 → 1489 | 286 → 287 | 637 → 637 | 826 → 805 | [Antes](calle/before/panorama.json) · [Después](calle/after/panorama.json) |
| Casa con lluvia, 12:45 | 2,67 → 2,76 | 1730 → 1730 | 1489 → 1489 | 286 → 287 | 637 → 637 | 865 → 825 | [Antes](calle/before/casa-lluvia.json) · [Después](calle/after/casa-lluvia.json) |
| Casa, medianoche | 2,61 → 2,71 | 1725 → 1725 | 1489 → 1489 | 286 → 287 | 637 → 637 | 869 → 829 | [Antes](calle/before/casa-noche.json) · [Después](calle/after/casa-noche.json) |
| Cruce despejado, 12:45 | 2,71 → 2,76 | 1652 → 1652 | 1430 → 1430 | 286 → 287 | 637 → 637 | 836 → 831 | [Antes](cruce/before/cruce-mediodia.json) · [Después](cruce/after/cruce-mediodia.json) |
| Cruce con nubes, 16:00 | 2,72 → 2,76 | 1652 → 1652 | 1430 → 1430 | 286 → 287 | 637 → 637 | 946 → 777 | [Antes](cruce/before/cruce-tarde.json) · [Después](cruce/after/cruce-tarde.json) |
| Entrada con farol, 22:04 | 2,67 → 2,67 | 1731 → 1731 | 1498 → 1498 | 287 → 287 | 637 → 637 | 1088 → 986 | [Antes](luna/before/sendero-2204.json) · [Después](luna/after/sendero-2204.json) |

La cuenta de texturas de la ruta principal incluye la nueva máscara de 84 KiB. El heap corresponde a la muestra de recursos del navegador. Queda pendiente medir VRAM total, capacidad sin tope de FPS y el rendimiento en la GTX 1060 Super indicada.

## Verificaciones

- Pasaron TypeScript y once suites del proyecto sobre la versión final. Cubren pasto y LOD, clima, señalización y faroles, presupuesto de luces, shader de follaje, cielo, resolución, biomas, vegetación, edificios Rev3 y transitabilidad de Brisalia. Se verificaron también las dos orientaciones de triángulos que puede producir la importación de las matas, sus UV y su recuento de triángulos. [Prueba de geometría y distribución](../../tests/grass-lod.test.cjs)
- El servidor local de la partida en el puerto 5173 entregó los módulos actualizados de iluminación nocturna y pasto. Las capturas se tomaron desde el mismo proyecto en el puerto 5187 con una partida temporal.
- Las tomas cargaron los 28 edificios con el terreno principal de 17 capas. La única incidencia en la consola fue el 404 preexistente de `favicon.ico`. [Registro](calle/after/browser-errors.json)
- En el mediodía de B01, al activar la sombra en los shaders de terreno y camino cambiaron **22741 píxeles estables** en al menos ocho niveles. La lectura de la máscara de copas encontró 6383 texeles por encima de media cobertura. [Sombra en la imagen real](calle/after/sombras-en-suelo.json)
- A 420 unidades, los promedios RGB del mismo árbol fueron (153, 156, 144), (156, 158, 145), (146, 151, 144) en geometría cercana, intermedia e impostor. La comprobación cubre un ángulo y un ejemplar. [Imagen](calle/after/lod-arbol.png) · [Medición](calle/after/lod-arbol.json)
- En el paseo hacia la plaza, el LOD de detalles omitió 51 lotes visibles. Forzar su dibujo cambió 1838 píxeles estables en más de ocho niveles (0,09 % del cuadro). [Medición de fachada](cruce/after/detalle-distante.json)
- El recorrido por cuatro posiciones retuvo matas, sprites y contacto de ambos personajes. La primavera devolvió las flores a las copas. Se verificaron la cubierta de B19 con 79 comparaciones, la lluvia, el secado y la compilación del terreno alternativo. El cielo conservó sol y luna con efectos de movimiento. Tras 10 inmersiones se recuperaron color y recursos. [Primavera](calle/after/primavera-sol-bajo.png) · [Recorrido y lluvia](calle/after/recorrido.json) · [Cielo y efectos bajo el agua](calle/after/postprocess.json)
- Comparación nocturna sobre el PNG de 1920 × 1080, sin filtros de captura. Se midió la mediana del gris de pantalla BT.601 en los rectángulos (874, 283)–(927, 349), junto al farol, y (100, 443)–(182, 500), en piedra a la sombra. Son valores de pantalla en este encuadre.

## Reproducción

Servir con `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5187`. Ejecutar `node scripts/review-brisalia-style.mjs after` con uno de los indicadores `--street`, `--cruce` o `--luna`. Cada corrida abre su propio perfil temporal y reemplaza los resultados de esa carpeta. Para el ensayo del árbol usar `after --street --lod-only`. Las referencias de esta segunda pasada se conservan en las carpetas `before`. [Capturador](../../scripts/review-brisalia-style.mjs) · [Pruebas WebGL](../../tests/brisalia-style.browser.mjs) · [Resultados de la primera pasada y fallos de base conocidos](REVISION.md)
