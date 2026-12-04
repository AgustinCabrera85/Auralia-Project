# La pradera de Brisalia y el palacio de noche

## Capturas del juego

La ladera se fotografió antes y después a las 09:21 de un día despejado de otoño. Las dos tomas comparten la posición de Santi, la cámara y la resolución de 1440 × 900. Se ven la textura entre las matas, su apertura y la transición al pie del árbol. Dogo y el viento siguieron su animación. [Antes](meadow-before.png) · [Después](meadow-after.png) · [Cruce del pueblo al mediodía, 1920 × 1080](rendimiento/cruce-mediodia.png)

En las fotos del palacio son las 22:04. La pareja de cada fila muestra el mismo sitio con la linterna guardada y equipada. El suelo bajo las velas permite reconocer el pasillo. En la cámara real este, la luz en la mano alcanza a Dogo, el borde de la cama y las tablas cercanas. [Comparación de las tres escenas](comparacion.jpg) · [Pasillo con velas](pasillo-unarmed.png) · [Pasillo con linterna](pasillo-lantern.png) · [Cámara en penumbra](camara-unarmed.png) · [Cámara con linterna](camara-lantern.png)

## Cambios y controles artísticos

| Sistema | Ajuste |
|---|---|
| Suelo | La pradera incorpora hojas de trébol, hierba fina y briznas secas en el color y el relieve de las dos capas ya existentes. La grava aflora según la pendiente y una máscara irregular. El efecto se desvanece con la distancia. La escala UV es 0,135 y la intensidad de la normal es 0,285. [Detalle vegetal](../../src/world/materials/MeadowSurface.ts) · [Mezcla del terreno](../../src/world/materials/TerrainBiomeMaterial.ts) · [Escalas](../../src/world/materials/BiomeMaterialCatalog.ts) |
| Vegetación | Las hojas se abren e inclinan a alturas distintas. Las matas cortas y floridas tienen hojas anchas cerca de las raíces. La distribución introduce grupos de margaritas, matorral y yuyos en pradera y banquina. Las copas conservan su pigmento estacional y reciben sombra hacia el interior. [Forma de las matas](../../src/world/grass/GrassClumpGeometry.ts) · [Distribución del pasto](../../src/world/grass/GrassPatchData.ts) · [Plantas](../../src/world/vegetationData.ts) · [Copas](../../src/world/AuraliaFoliageWind.ts) |
| Candelabros | Hay 24 piezas de cuatro velas repartidas entre ambas plantas. Se reutilizan dos luces locales. Las paredes, las puertas cerradas y el entrepiso intervienen en la selección. Un mapa de sombra de 256 px se reutiliza mientras la vela y las puertas permanezcan en la misma posición. [Geometría y ubicación](../../src/world/palace/PalaceChandeliers.ts) · [Selección, intensidad y sombras](../../src/world/palace/BrisaliaPalace.ts) |
| Linterna de Santi | La tecla **5** equipa la linterna cuando está en el inventario. Cuelga de la mano derecha, sigue la animación e ilumina hasta 13 unidades del mundo. En interiores nocturnos tiene sombra local propia. Al cambiar de herramienta se guarda. [Linterna](../../src/game/CarriedLantern.ts) · [Mano y equipo](../../src/game/SantiCharacter.ts) · [Luz sobre suelo y caminos](../../src/world/materials/OutdoorGroundLight.ts) |

## Verificación

Pasaron la compilación con TypeScript y Vite y las pruebas de biomas, vegetación, pasto y LOD, viento del follaje, faroles, presupuesto de luces, dominio y Santi. El atlas distante se horneó con la misma geometría de las matas cercanas. La prueba de pasto registró 35.217 ubicaciones en el muestreo del pueblo y 1.802 en el de la laguna. [Resultado del muestreo](../geographic-source/grass/validation.json)

Las pruebas de navegador usaron una partida temporal. En el pasillo se verificaron dos luminarias activas y sombras tanto de las velas como de la luz portátil. En la cámara real había cero luminarias fijas activas. También se comprobó el cambio de equipo, la transición de las 05:55 al mediodía y el apagado de las luminarias al abandonar el palacio. El registro de la corrida de rendimiento contiene un 404 de `favicon.ico`. [Prueba en el juego](../../tests/palace-and-meadow.browser.mjs) · [Registro de consola](rendimiento/browser-errors.json)

## Rendimiento a 1920 × 1080

Chrome, WebGL 2 con ANGLE y Direct3D 11, RTX 3090, Core i7-8700K, calidad equilibrada y límite de 60 FPS. Cada serie abarca diez segundos una vez cargados los sectores. En el cruce se reprodujo la cámara de la revisión anterior a las 12:45. En el pasillo se invirtió el orden de equipamiento al repetir la prueba con una segunda partida temporal.

| Escena y corrida | FPS | Cuadro P95 / P99, ms | CPU actualización / render, ms | GPU media, ms | Dibujos por cuadro | Triángulos por cuadro |
|---|---:|---:|---:|---:|---:|---:|
| [Cruce, versión anterior](../brisalia-style/cruce/after/cruce-mediodia.json) | 50,9 | 24,5 / 28,9 | 7,26 / 11,93 | 9,46 | 435 | 2,76 M |
| [Cruce actual, primera](rendimiento/cruce-mediodia.json) | 42,1 | 31,8 / 38,5 | 8,35 / 14,94 | 9,45 | 435 | 2,84 M |
| [Cruce actual, segunda](repeticion/cruce-mediodia.json) | 50,6 | 25,7 / 33,9 | 7,32 / 11,97 | 8,96 | 435 | 2,85 M |
| [Pasillo con velas, primera](rendimiento/pasillo-sin-linterna.json) | 27,0 | 57,8 / 99,4 | 8,31 / 28,14 | 21,64 | 877 | 3,34 M |
| [Pasillo con velas, segunda](repeticion/pasillo-sin-linterna.json) | 46,8 | 27,6 / 30,7 | 1,86 / 19,11 | 14,82 | 877 | 3,34 M |
| [Pasillo con linterna, primera](rendimiento/pasillo-con-linterna.json) | 36,8 | 38,1 / 44,0 | 2,59 / 24,12 | 16,65 | 929 | 3,40 M |
| [Pasillo con linterna, segunda](repeticion/pasillo-con-linterna.json) | 38,1 | 35,2 / 40,4 | 4,64 / 21,07 | 17,86 | 931 | 3,40 M |

En el cruce se mantuvieron las 435 llamadas de dibujo, con unos 80.000–90.000 triángulos más por cuadro. Aumentó el tiempo del 1 % de cuadros más lentos en ambas corridas. En el pasillo, equipar la linterna añadió unas 53 llamadas de dibujo y 60.000 triángulos por cuadro. Los tiempos de CPU variaron especialmente al entrar al palacio. Queda pendiente medir en la GTX 1060 Super indicada.

## Reproducción

Con el proyecto servido en el puerto 5173, `node scripts/check-startup.cjs meadow-after` fotografía la ladera y `node scripts/check-startup.cjs palace-candles` fotografía los interiores. La referencia de la ladera corresponde al código anterior a los cambios. Para repetir las mediciones se usa `node scripts/review-brisalia-style.mjs after --pradera`. El argumento adicional `--repetir` invierte el orden de las dos tomas del pasillo. [Capturador](../../scripts/check-startup.cjs) · [Medición](../../scripts/review-brisalia-style.mjs)
