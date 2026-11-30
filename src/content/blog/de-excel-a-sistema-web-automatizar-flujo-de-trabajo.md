---
title: "De archivos de Excel a un sistema web que te ahorra tiempo"
seoTitle: "De Excel a un sistema web: automatiza tu flujo de trabajo"
date: "2026-11-30"
description: "Comparar archivos de Excel a mano toma tiempo. Te cuento cómo pasé esa tarea a SQL y un panel web para revisar, ajustar y descargar resultados."
slug: "de-excel-a-sistema-web-automatizar-flujo-de-trabajo"
categories:
  - "Desarrollo Web"
  - "PyMEs"
tags:
  - "automatizar excel"
  - "sistema web para empresas"
  - "SQL"
  - "panel web"
  - "automatización de procesos"
  - "desarrollo web Puebla"
featured: false
cover: "/images/posts/de-excel-a-sistema-web-automatizar-flujo-de-trabajo-2.jpg"
coverLabel: "Laptop con una hoja de cálculo de filas de colores y una mano sosteniendo un celular con un chat abierto"
---

Hay tareas que parecen sencillas hasta que las haces en Excel cada semana. Abres dos archivos, buscas coincidencias, copias columnas, revisas que no se haya movido nada y rezas para que la fórmula no se rompa. Si te suena familiar, este artículo es para ti.

Te cuento un caso real de mi trabajo: una tarea que hacía a mano en Excel y que terminé convirtiendo en un proceso automatizado con un panel web.

## El problema: empatar dos archivos de Excel

La tarea consistía básicamente en comparar dos archivos de Excel. Para llegar al resultado había que empatar una clave de producto que aparecía en ambos y, a partir de ahí, regresar las columnas que se necesitaban.

Cada archivo traía información distinta:

- **Archivo 1:** la clave de producto, una descripción, una fecha y más detalles.
- **Archivo 2:** la clave de producto, la cantidad utilizada y la fecha.

El resultado final debía entregarse en otro archivo de Excel.

## Primer intento: fórmulas de Excel

Lo primero que hice fue intentarlo con fórmulas de Excel. Se podía, pero era muy engorroso: había que armar y revisar las fórmulas, cuidar que las claves coincidieran y repetir el proceso cada vez que llegaban archivos nuevos.

Cuando una tarea depende de tanto trabajo manual, es más fácil equivocarse y cuesta más repetirla.

## La idea que cambió el enfoque: llevarlo a SQL

Le platiqué el problema a un compañero de la empresa y me sugirió algo que no había considerado: volcar los dos archivos en tablas de SQL.

Así lo hice. En lugar de pelearme con fórmulas, los datos quedaron en tablas y el cruce por clave de producto se resolvió consultando esa información. Las columnas necesarias salían como resultado sin tener que copiar y pegar nada.

![Hombre con delantal escaneando con un lector de código de barras una caja en una bodega, con una laptop que muestra una hoja de cálculo y una tableta con la pantalla de Inventario y el mensaje Entrada registrada](/images/posts/de-excel-a-sistema-web-automatizar-flujo-de-trabajo-1.jpg)

## El resultado: un panel web para revisar y descargar

No me quedé en el cruce de datos. Armé un panel web donde un revisor puede ver los resultados directamente. Desde ahí tiene dos opciones:

- Hacer ajustes si algo requiere corrección.
- Descargar el resultado directo, ya en un archivo de Excel.

Así el Excel dejó de ser el lugar donde se hace todo el trabajo y pasó a ser solo el formato de entrega. [CONFIRMAR: cuánto tiempo tomaba la tarea antes y cuánto toma ahora]

## Qué aprendí de este proceso

- **Pedir una segunda opinión sirve.** La solución vino de platicarlo con un compañero.
- **Excel es excelente, pero tiene límites.** Cuando cruzas archivos con frecuencia, conviene que los datos vivan en un lugar más ordenado.
- **Quien revisa necesita ver, corregir y descargar.** Un panel sencillo lo logra sin pedirle que entienda fórmulas.

## Cuándo vale la pena dar el salto

Si repites la misma tarea en Excel con cierta frecuencia, si dependes de copiar y pegar entre archivos o si una persona revisa resultados antes de entregarlos, probablemente hay algo que se puede automatizar.

No hace falta empezar con un sistema enorme. Un primer paso puede ser resolver una sola tarea, como esta, y crecer desde ahí.

## Del Excel a tu sistema

Si tu equipo ya envía cotizaciones o manejas inventarios por WhatsApp y las controlas en Excel, cuéntame cómo les dan seguimiento. Revisemos qué tendría sentido incluir en una primera versión de tu sistema.

Puedes conocer más en la página de [servicios](https://pedrorojas.lat/services/).
