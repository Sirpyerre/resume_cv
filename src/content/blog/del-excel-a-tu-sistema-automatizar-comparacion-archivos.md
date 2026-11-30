---
title: "Del Excel a tu sistema: cómo automaticé una comparación"
seoTitle: "Del Excel a tu sistema: automatiza tareas en Excel"
date: "2026-11-30"
description: "Comparar dos archivos de Excel con fórmulas era engorroso. Así lo resolví con tablas SQL y un panel web para revisar y descargar resultados."
slug: "del-excel-a-tu-sistema-automatizar-comparacion-archivos"
categories:
  - "Desarrollo Web"
  - "PyMEs"
tags:
  - "automatización de procesos"
  - "Excel"
  - "SQL"
  - "panel web"
  - "sistemas para PyMEs"
  - "Puebla"
featured: false
---

Muchas tareas del día a día en una empresa viven en Excel: se abre un archivo, se abre otro, se comparan datos a mano y se arma un tercer archivo con el resultado. Funciona, hasta que la tarea se repite, se vuelve lenta o depende de que alguien se acuerde de cada paso.\n\nEn este artículo te cuento un caso real que me tocó resolver: pasar una tarea hecha en Excel a un proceso automatizado.\n\n## La tarea: comparar dos archivos de Excel\n\nLa tarea consistía, básicamente, en comparar dos archivos de Excel. Para obtener el resultado había que empatar unas claves entre ambos y luego regresar las columnas que se necesitaban.\n\nLos archivos eran así:\n\n- **Archivo 1:** la clave de producto, una descripción, la fecha y más detalles.\n- **Archivo 2:** la clave de producto, la cantidad de producto utilizada y la fecha.\n\nEl resultado final tenía que entregarse como otro archivo de Excel.\n\n## Primer intento: fórmulas de Excel\n\nLo intenté primero con fórmulas de Excel. Se puede, pero me resultó muy engorroso: había que empatar las claves, traer las columnas correctas y cuidar que todo siguiera funcionando cada vez que cambiaban los archivos.\n\nCuando una hoja de cálculo se llena de fórmulas encadenadas, cada ajuste se siente como un riesgo. Ahí fue cuando decidí pedir otra opinión.\n\n## La sugerencia que cambió el enfoque\n\nLe platiqué el problema a un compañero de la empresa y me sugirió algo distinto: en lugar de pelear con las fórmulas, volcar los dos archivos en **tablas de SQL**.\n\nLa idea es simple. Cada archivo se convierte en una tabla, y la base de datos se encarga de empatar las claves de producto y devolver solo las columnas que necesitas. Es justo el tipo de trabajo para el que está hecha.\n\n## Del archivo al panel web\n\nLo hice así: cargué los dos archivos en tablas de SQL y construí un **panel web** donde un revisor puede ver los resultados.\n\nDesde ahí, la persona tiene dos caminos:\n\n- **Hacer ajustes** a los resultados antes de darlos por buenos.\n- **Descargar directamente** el resultado como archivo de Excel.\n\nEl entregable final sigue siendo un Excel, que era lo que se necesitaba. Lo que cambió es cómo se llega a él: ya no se arma a mano, y alguien puede revisarlo antes de descargarlo.\n\n[CONFIRMAR: cuánto tiempo tomaba la tarea antes y cuánto después de automatizarla, si quieres incluir ese dato]\n\n## Qué me dejó esta experiencia\n\n- **Excel sirve, pero tiene un límite.** Cuando el trabajo es empatar datos entre archivos de forma repetida, conviene pensar en otra herramienta.\n- **Platicar el problema ayuda.** La solución vino de comentarlo con un compañero, no de insistir con las fórmulas.\n- **El resultado puede seguir siendo familiar.** Automatizar no significa que tu equipo deje de usar Excel; puede seguir descargando sus archivos, pero con el trabajo pesado resuelto.\n- **Una persona puede revisar.** Un panel web permite validar y ajustar antes de entregar el resultado.\n\n## Cómo saber si tu proceso ya pide algo más que Excel\n\nHay señales claras: comparas archivos a mano cada vez, dependes de fórmulas que nadie se atreve a tocar, o el resultado final se arma con muchos pasos manuales.\n\nSi tu equipo ya envía cotizaciones o manejas inventarios por WhatsApp y las controla en Excel, cuéntame cómo les dan seguimiento. Revisemos qué tendría sentido incluir en una primera versión de tu sistema.
