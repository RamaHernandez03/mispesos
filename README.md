# mispesos.co 🇦🇷

Ranking en tiempo real de instrumentos de ahorro e inversión en Argentina.  
Para todos: el que invierte y el que nunca invirtió.

---

## ¿Qué hace?

- Consulta la **API pública del BCRA** para obtener la tasa de política monetaria
- Consulta la **API de CAFCI** para tasas reales de Fondos Comunes de Inversión money market
- Calcula y ranquea: billeteras virtuales, cauciones, plazos fijos, FCI
- Si las APIs fallan → usa fallback hardcodeado actualizado manualmente
- Cache de 10 minutos para no martelar las APIs
- Auto-refresh en el front cada 10 minutos

---

## Instalación

### Requisitos
- Node.js 18+ ([descargar](https://nodejs.org))

### Pasos

```bash
# 1. Clonar / descomprimir el proyecto
cd mispesos

# 2. Instalar dependencias
npm install

# 3. Levantar el servidor
npm start
# → http://localhost:3000

# O con auto-reload en desarrollo:
npm run dev
```

---

## Estructura del proyecto

```
mispesos/
├── server.js          ← Proxy Node.js + API /api/tasas
├── package.json
├── public/
│   ├── index.html     ← Frontend
│   ├── style.css      ← Estilos (dark mode incluido)
│   └── app.js         ← Lógica del cliente
└── README.md
```

---

## Endpoints del servidor

| Método | Path | Descripción |
|--------|------|-------------|
| GET | `/` | Frontend (index.html) |
| GET | `/api/tasas` | JSON con ranking e instrumentos |
| GET | `/api/health` | Health check |

### Ejemplo de respuesta `/api/tasas`

```json
{
  "fuente_bcra": true,
  "fuente_cafci": false,
  "politica_monetaria": 29.0,
  "ultima_actualizacion": "2026-03-16T12:00:00.000Z",
  "instrumentos": [
    {
      "id": "billetera",
      "nombre": "Billetera virtual / Cuenta remunerada",
      "tna": 32.0,
      "tea": 37.2,
      "rank": 1,
      "top_opciones": [...]
    },
    ...
  ]
}
```

---

## Actualizar tasas manualmente

Si las APIs del BCRA o CAFCI no devuelven datos, el servidor usa el objeto `FALLBACK`  
al inicio de `server.js`. Actualizalo manualmente con las tasas vigentes:

```js
// server.js, línea ~35
const FALLBACK = {
  politica_monetaria: 29.0,
  billetera_top: [
    { nombre: "Carrefour Banco", tna: 32.0, ... },
    ...
  ],
  ...
};
```

**Fuentes recomendadas para actualizar:**
- [Comparador de plazos fijos BCRA](https://www.bcra.gob.ar/BCRAyVos/Plazo_fijo_Valores.asp)
- [Tasas CAFCI](https://cafci.org.ar)
- [Ámbito Finanzas](https://ambito.com)
- [iProfesional](https://iprofesional.com)

---

## Agregar más instrumentos

En `server.js`, dentro del array `instrumentos` en `/api/tasas`, podés agregar:

```js
{
  id: "lecap",
  nombre: "Letras del Tesoro (Lecap)",
  descripcion: "...",
  tipo: "bursatil",
  tipo_label: "Mercado primario",
  tna: 34.5,
  tea: tna2tea(34.5),
  riesgo: "Bajo",
  minimo: "Desde $50.000",
  plazo: "Vencimiento fijo (30-360 días)",
  garantia: "Tesoro Nacional",
  top_opciones: [
    { nombre: "Balanz", tna: 34.5, nota: "Mercado primario" },
    ...
  ]
}
```

---

## Deploy a producción

Para subir a un VPS o Railway/Render/Fly.io:

```bash
# Variables de entorno opcionales
PORT=3000

# En Railway / Render: conectar repo y ya corre con npm start
```

Para dominio propio (mispesos.co):
- Registrá el dominio en NIC Argentina o un registrador internacional
- Apuntá el DNS al server
- Usá Nginx como reverse proxy + Certbot para HTTPS

---

## Licencia

MIT — hacelo tuyo.
