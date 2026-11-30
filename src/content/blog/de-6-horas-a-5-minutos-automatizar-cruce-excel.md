---
title: "De 6 horas a 5 minutos: automatizar un cruce de Excel"
seoTitle: "Automatizar cruces de Excel: de 6 horas a 5 minutos"
date: "2026-11-30"
description: "Una tarea de Excel que tomaba cerca de 6 horas ahora se resuelve en 5 minutos. Te cuento qué la hacía tan lenta y qué problemas tenía el proceso manual."
slug: "de-6-horas-a-5-minutos-automatizar-cruce-excel"
categories:
  - "Casos de Estudio"
  - "PyMEs"
tags:
  - "automatización"
  - "Excel"
  - "productividad"
  - "PyMEs"
  - "Puebla"
featured: false
---

Hay tareas que todos en la oficina sufren y nadie cuestiona porque "siempre se han hecho así". Una de ellas tomaba alrededor de **6 horas**. Hoy se resuelve en **5 minutos**.

En este artículo te cuento qué hacía tan lenta esa tarea, para que puedas revisar si algo parecido pasa en tu negocio.

## La tarea: empatar dos archivos de Excel

El trabajo consistía en cruzar la información de dos archivos usando fórmulas de Excel. Parece sencillo, pero en la práctica se complicaba por varias razones.

## Por qué tardaba tanto

- **Archivos pesados.** A veces los archivos eran tan grandes que Excel se trababa y había que esperar o volver a empezar.
- **Verificación a mano.** Muchas veces los resultados de las fórmulas no se podían dar por buenos y había que revisarlos uno por uno.
- **Limpieza de celdas.** Antes de cruzar los datos, había que limpiar las celdas para que coincidieran.
- **Columnas que cambiaban de lugar.** La columna con el código no siempre estaba en la misma posición, así que las fórmulas no se podían reutilizar tal cual.

Cada uno de esos puntos suma minutos, y juntos se convertían en una jornada casi completa.

## El resultado: de 6 horas a 5 minutos

La tarea que antes ocupaba alrededor de 6 horas ahora se completa en unos 5 minutos. Para automatizar el cruce, usé PHP para eliminar los caracteres que impedían comparar las celdas y cargué los datos de ambos reportes en tablas SQL. La herramienta reconocía los códigos de producto por su formato, así que podía encontrar la columna correcta aunque cambiara de lugar. Luego usaba esos códigos para identificar qué registros correspondían al mismo producto en los dos reportes.

El caso es de una empresa que administraba equipos móviles, en particular iPads, y que necesitaba cruzar dos reportes de Excel para actualizar su inventario en SAP. Antes, preparar el archivo que se subía a SAP tomaba alrededor de seis horas.

## Cómo saber si tienes una tarea así

Si en tu negocio hay un proceso con Excel que se repite y te hace pensar "esto debería ser más rápido", fíjate si tiene alguna de estas señales:

- Los archivos se ponen lentos o se traban.
- Tienes que revisar los resultados a mano para confiar en ellos.
- Hay que limpiar los datos cada vez antes de empezar.
- La estructura de los archivos cambia y obliga a rehacer fórmulas.

Si reconoces dos o más, probablemente vale la pena revisar ese proceso con calma.
