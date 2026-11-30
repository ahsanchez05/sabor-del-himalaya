# Registro de ejecución PU-15-03-v1-unitaria-e1

- **Sprint / versión:** Sprint 2 / v2
- **Historia / criterio / prueba:** US-15 / CA15.1, CA15.2 / PU-15-03
- **Fecha / ejecutor:** 30/11/2026 / David
- **Entorno probado:** Vitest local + Supabase simulado (prueba unitaria)
- **Datos iniciales:** Presupuesto simulado con un menú del día (15 €) y 2 unidades de un plato de la carta (12,50 €)
- **Pasos:** Pedir el presupuesto del pedido con el menú y el plato; repetirlo con un total que no cuadra
- **Esperado:** Se aceptan las dos líneas en el mismo pedido y el total es 15 € + 2 × 12,50 € = 40 €; un total que no cuadra se rechaza
- **Obtenido:** Presupuesto con una línea de menú y otra de carta y total de 40,00 €; el total de 39,99 € se rechaza.
- **Resultado:** Superada
- **Defecto:** 
