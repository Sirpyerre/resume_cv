---
title: "Del Excel a tu sistema: automatiza comparar dos archivos"
seoTitle: "De Excel a un proceso automatizado con SQL y panel web"
date: "2026-11-30"
description: "Comparar dos archivos de Excel con fórmulas era engorroso. Así lo resolví con tablas SQL y un panel web para revisar, ajustar y descargar resultados."
slug: "del-excel-a-tu-sistema-automatizar-comparacion-archivos"
categories:
  - "Casos de Estudio"
  - "PyMEs"
  - "Desarrollo Web"
tags:
  - "automatizar excel"
  - "excel a sistema"
  - "SQL para PyMEs"
  - "panel web"
  - "control de inventarios"
  - "desarrollo web Puebla"
featured: false
cover: "/images/posts/del-excel-a-tu-sistema-automatizar-comparacion-archivos-1.jpg"
coverLabel: "Persona escaneando el código de barras de una caja en una bodega, con una laptop con hoja de cálculo y una tableta con pantalla de Inventario"
---

Hay tareas en Excel que empiezan sencillas y terminan siendo un dolor de cabeza. Tienes dos archivos, necesitas cruzarlos y, cada vez que toca hacerlo, vuelves a pelear con las mismas fórmulas. Si te suena familiar, este caso es para ti.

Te cuento cómo pasé de una tarea manual en Excel a un proceso automatizado, y qué lo hizo posible.

## La tarea: comparar dos archivos de Excel

La tarea consistía, básicamente, en comparar dos archivos para obtener un resultado. Los dos tenían una **clave de producto**, y esa clave era lo que había que empatar.

- **Archivo 1:** la clave de producto, una descripción, la fecha y más detalles del producto.
- **Archivo 2:** la clave de producto, la cantidad utilizada y la fecha.

Con eso había que empatar las claves (que venían repartidas en un par de columnas) y regresar las columnas requeridas. El resultado final tenía que entregarse en otro archivo de Excel.

## Primer intento: fórmulas de Excel

Lo intenté primero con fórmulas de Excel. Se podía, pero era muy engorroso: había que armar el cruce, cuidar que las claves coincidieran y repetir el proceso con cada archivo nuevo.

Cuando una tarea se vuelve así de pesada, es una señal. No siempre el problema es que no sepas usar Excel; a veces la herramienta simplemente ya no es la adecuada para lo que estás pidiéndole.

## La sugerencia que cambió el enfoque

Le platiqué el problema a un compañero de la empresa y me sugirió algo distinto: volcar los dos archivos en **tablas de SQL**.

La idea es sencilla. En lugar de cruzar hojas con fórmulas, cada archivo se carga como una tabla y el cruce por clave de producto se hace con una consulta. Así lo hice, y la tarea salió.

## El resultado: un panel web para revisar

No me quedé en la consulta. Armé un **panel web** donde un revisor puede ver los resultados del cruce directamente. Desde ahí puede:

- Revisar la información que arrojó el proceso.
- Hacer ajustes cuando haga falta.
- Descargar el resultado directo, en Excel, como se entregaba antes.

El entregable final sigue siendo el archivo que el equipo ya conocía. Lo que cambió es cómo se llega a él: ya no depende de que alguien arme fórmulas a mano.

![Laptop con una hoja de cálculo de filas con celdas de colores junto a una mano que sostiene un celular con una conversación de chat y un documento adjunto, sobre una mesa de madera con una taza decorada y una pluma](/images/posts/del-excel-a-tu-sistema-automatizar-comparacion-archivos-2.jpg)

## Qué me dejó este caso

- **Excel sigue siendo útil**, pero cuando una tarea implica cruzar archivos una y otra vez, conviene pensar en un proceso.
- **Platicar el problema ayuda.** La solución vino de comentarlo con un compañero.
- **Un revisor necesita ver y ajustar**, no solo recibir un archivo. Por eso el panel web fue parte clave.
- **No hay que tirar lo que ya funciona.** Se conservó la descarga en Excel porque es el formato que el equipo ya usa.

## Del Excel a tu sistema

Si tu equipo ya envía cotizaciones o manejas inventarios por WhatsApp y las controla en Excel, cuéntame cómo les dan seguimiento. Revisemos qué tendría sentido incluir en una primera versión de tu sistema.

Puedes ver más sobre cómo trabajo en la página de [servicios](https://pedrorojas.lat/services/).
