# Brisalia · revisión visual

La versión actual y sus capturas a pie de calle están en la [segunda pasada visual](SEGUNDA-PASADA.md). Las comparaciones de este documento corresponden a la primera pasada.

En la casa taller B01 se ve ahora suelo entre las matas, incluso junto al camino. El árbol de primer plano conserva el amarillo de otoño y muestra ramas ocres dentro de la copa. En la panorámica se distingue mejor el relieve de la ladera detrás de la casa. La escena cercana también registró el mayor aumento del tiempo de cuadro. [Comparación de las cuatro vistas](comparacion.jpg)

| Escena | Referencia a 1920 × 1080 | Resultado a 1920 × 1080 |
|---|---|---|
| Casa, 14:00, despejado | [Antes](before/casa-dia.png) | [Después](after/casa-dia.png) |
| Panorama, 14:00, despejado | [Antes](before/panorama.png) | [Después](after/panorama.png) |
| Casa, 14:00, lluvia | [Antes](before/casa-lluvia.png) | [Después](after/casa-lluvia.png) |
| Casa, 00:00, despejado | [Antes](before/casa-noche.png) | [Después](after/casa-noche.png) |

## Cambios y controles artísticos

| Sistema | Implementación y parámetros |
|---|---|
| Pasto | En `GrassPatchData.ts`, `GRASS_HEIGHT` expresa la altura como fracción de Santi. Corta 15–22 %, media 23–34 %, alta 35–45 % y flor 26–36 %. La probabilidad de la alta depende de fertilidad, densidad y distancia a la banquina. La matriz de cada mata contiene su ancho, inclinación y altura, compartidos por los dos LOD. `GrassWindPlugin.ts` orienta la flexión con el viento ambiental y oscurece la raíz. `GrassDistancePlugin.ts` escala el contacto de los dos personajes por la altura efectiva. |
| Caminos | El pintado y la plantación consultan el mismo borde irregular de `brisaliaRoadEdge`. `BrisaliaVillage.ts` gradúa el ancho del hombro y calcula la exposición de sus vértices cerca de las fundaciones. La densidad de matas aumenta gradualmente a lo largo de tres unidades del mundo al alejarse del borde. |
| Copas | En `AuraliaFoliageWind.ts`, `AutumnCanopyPlugin` combina la posición de cada ejemplar, la altura y el valor pintado de la hoja para variar entre ocre y dorado. La transición de estación y la atenuación nocturna siguen el reloj existente. El impostor recibe la misma semilla que el árbol. El atlas compartido conserva su máscara de hojas y la corteza. |
| Luz y humedad | `EnvironmentSystem.ts` alimenta `OutdoorGroundLight.ts` con la luz hemisférica y la lluvia reales. Las constantes de tiempo son 12 s para mojar y 65 s para secar. `TerrainBiomeMaterial.ts`, `TerrainMaterialV2.ts` y `VillageRoadMaterial.ts` decodifican el pigmento antes de iluminar y mezclan la niebla en lineal antes de la salida. `DistantRiver.ts` convierte al mismo espacio el color pintado de los ríos distantes. La tierra húmeda absorbe más luz que los adoquines. |
| Arquitectura | `ExposedRainMaterial.ts` modula el albedo y la rugosidad de las caras expuestas de las tejas y del jardín del palacio. Los interiores conservan sus mapas secos. `BrisaliaVillage.ts` ajusta el roble sobre su textura y mantiene los pigmentos residenciales del estuco. `PalaceMaterials.ts` diferencia hierro, latón y oro por rugosidad y metalicidad. La piedra conserva su relieve y desgaste localizado, y el vidrio su transparencia y rugosidad de 0,18. |
| Sombras cercanas | `WorldView.ts` conecta `SceneryShadows.ts` al mapa solar de personajes de 1024². Hasta dos edificios aportan una copia de profundidad de sus paredes y techos, con hasta 4800 triángulos por edificio. `AuthoredAssets.ts` y `VegetationSystem.ts` prestan la geometría de árboles cercanos. El límite compartido de árboles es cuatro ejemplares, ocho dibujos y 12 000 triángulos. El radio de selección es de 36 unidades. `CharacterShadowSampling.ts` suaviza la salida del frustum en terreno y caminos. La noche retira los emisores del entorno. |

La ruta observada en el juego fue `PlayableWorld → TerrainStream → TerrainBiomeMaterial → BiomeTextureArrays`. El material terminó de cargar sus 17 capas compartidas con fuentes de 1024 y arrays de 512. En Babylon 9.32.0 los arrays RGBA y las texturas ordinarias de caminos usadas aquí entregan RGB codificado al shader. Los shaders propios usan los helpers de conversión del motor. Los factores de rugosidad, normales, máscaras y alfa conservan su espacio de datos. La exposición y el tone mapping globales conservan la configuración del juego.

## Medición de rendimiento

Intel Core i7-8700K, NVIDIA GeForce RTX 3090, Windows, Chrome 158 headless, ANGLE D3D11, WebGL 2, perfil Equilibrada, DPR 1. Resolución interna y viewport de 1920 × 1080. El motor tenía un tope de 60 FPS. Cada celda presenta **antes → después**. Los percentiles corresponden al intervalo real entre cuadros. Los tiempos de CPU y GPU son medias independientes y pueden solaparse.

| Vista | Cuadros | FPS | P95 / P99 antes (ms) | P95 / P99 después (ms) | CPU actualización (ms) | CPU render (ms) | GPU (ms) | Dibujos por cuadro |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Casa, día | 599 → 549 | 59,9 → 55,0 | 20,9 / 24,9 | 27,1 / 39,1 | 4,29 → 4,97 | 10,83 → 12,13 | 7,32 → 8,06 | 283 → 289 |
| Panorama | 592 → 598 | 59,3 → 59,8 | 21,1 / 24,9 | 21,0 / 29,3 | 0,89 → 0,93 | 11,41 → 11,01 | 8,45 → 8,53 | 317 → 323 |
| Casa, lluvia | 593 → 587 | 59,3 → 58,7 | 21,0 / 26,1 | 22,1 / 32,2 | 0,99 → 1,06 | 11,89 → 12,96 | 6,88 → 7,59 | 287 → 293 |
| Casa, noche | 599 → 576 | 59,9 → 57,6 | 21,0 / 22,0 | 23,3 / 31,1 | 0,83 → 1,03 | 10,56 → 12,44 | 7,20 → 7,97 | 272 → 272 |

En la casa de día los triángulos medios pasaron de 2,627 a 2,644 millones. Las mallas residentes pasaron de 1698 a 1730, las geometrías de 1462 a 1489 y los materiales de 636 a 637. Ambas corridas registraron 286 texturas y 502 parches de pasto residentes. El cambio de banquina dio 785 matas cercanas y 5313 sprites, frente a 753 y 5068. El heap JS al final de esa ventana fue de 822 y 815 MiB respectivamente. El contador excluye VRAM y memoria nativa del navegador. Las series por cuadro y los contadores de recursos están en el JSON que acompaña cada PNG. [Muestra inicial](before/casa-dia.json) · [Muestra final](after/casa-dia.json)

Una ventana por condición permite describir el coste observado. En la casa, seis dibujos solares adicionales coincidieron con 0,74 ms más de GPU y un P99 14,2 ms mayor. La muestra nocturna también subió de P99 con los emisores retirados. Para atribuir toda la variación a un efecto concreto harían falta corridas repetidas con ese efecto conmutado. Queda pendiente medir la GTX 1060 Super solicitada y la capacidad sin límite de FPS.

## Comprobaciones

- El juego cargó los 28 edificios, incluido el castillo de Nácar. La consola registró únicamente el 404 de `favicon.ico`, presente también en la referencia. [Registro final](after/browser-errors.json)
- En primavera a las 07:30, con el sol a baja altura, se recuperó el color original de las hojas. Un ensayo con la escena detenida encontró **153 279 píxeles de profundidad** más próximos al sol al activar los emisores de B01 y los árboles. La noche retiró todos los emisores locales. La revisión de las vistas cubre esos encuadres y ángulos. [Primavera](after/primavera-sol-bajo.png) · [Sombra, recorrido y lluvia](after/recorrido.json)
- A 420 unidades se renderizó el mismo árbol otoñal con el mismo sol, niebla y ángulo. El RGB medio visible fue (157,145,98) en el modelo cercano, (157,144,98) en el intermedio y (156,143,99) en el impostor. El atlas mostró una copa más llena, con 3322 píxeles cubiertos frente a 2813 del intermedio. La prueba cubre un ejemplar y un ángulo. [Comparación de LOD](after/lod-arbol.png) · [Medición](after/lod-arbol.json)
- En el desplazamiento de 54 unidades hubo pasto cercano y sprites en las cuatro posiciones, con coordenadas activas de contacto para Santi y Dogo. La prueba de distribución verificó 30 991 matas del pueblo, los accesos, las pendientes, las raíces y la reutilización de parches. [Validación de pasto](../geographic-source/grass/validation.json)
- La humedad llegó a 0,674 durante la lluvia, bajó a 0,289 al despejar y siguió secándose hasta 0,130. En B19, 79 consultas de cubierta coincidieron con la geometría de colisión. La lluvia en calidad media mantuvo dos dibujos durante la tormenta y cero al apagarse. El shader de terreno de compatibilidad compiló sobre una tesela real en WebGL 2. Quedan sin medir un dispositivo WebGL 1 y la exposición exacta bajo cada voladizo.
- Las pruebas GPU del cielo, sol y luna pasaron con doble salto, patada y sprint. En diez ciclos de inmersión, `SpeedMotionBlur` recuperó el píxel central de referencia (184,127,82) y el recuento de recursos permaneció estable. [Pruebas GPU](after/postprocess.json)
- Pasaron el chequeo de tipos y el build de producción. Vite avisó del tamaño de algunos chunks. Pasaron las pruebas de pasto y LOD, follaje, clima, cielo, iluminación, faroles, resolución, biomas, streaming de terreno, construcción, personajes, movimiento, combate, habilidades, fauna y nivelación de Brisalia.
- La suite general se detiene en `regional-relief.test.cjs:21`. Al continuar las pruebas por separado también fallaron `world-forest.test.cjs:29` (densidad del bosque) y `geographic-features.test.cjs:153` (estado de construcción nulo). Los tres fallos se reprodujeron con el código de referencia `6cd07b6`.

## Reproducción

Servir el proyecto con `node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5187`. El capturador abre la entrada del juego con `?qa&telemetry` en un perfil temporal propio. Usa Chrome local o el ejecutable indicado por `AURALIA_TEST_CHROME`. [Capturador](../../scripts/review-brisalia-style.mjs) · [Pruebas de render](../../tests/brisalia-style.browser.mjs)

Ejecutar `node scripts/review-brisalia-style.mjs after` para los cuatro encuadres y las pruebas de recorrido. Ejecutar `node scripts/review-brisalia-style.mjs after --lod-only` para el árbol. Para repetir la referencia, servir el código de `6cd07b6` desde una copia independiente y ejecutar el mismo capturador con `before`. Los nombres de etapa determinan la carpeta de salida y una nueva corrida reemplaza sus capturas.

El jugador está en X −1293,43, Z 1647,14 junto a B01. En los cuatro pares coinciden posición del jugador, cámara, objetivo, hora, clima y estación. Cada condición asienta el reloj ambiental, espera seis segundos y las colas de pasto, terreno y carga, y registra diez segundos de telemetría F8. La animación de viento, fauna y lluvia sigue en marcha entre capturas.
