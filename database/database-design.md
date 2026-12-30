# Diseño de la base de datos

Kami-setas usa dos tablas de Amazon DynamoDB: `Productos` y `Pedidos`. El motivo de cada decisión está en el [README](README.md).

```mermaid
flowchart LR
    L["AWS Lambda"]
    subgraph DynamoDB
        P[("Productos<br/>clave: producto_id<br/>incluye variantes y stock")]
        O[("Pedidos<br/>clave: pedido_id")]
    end
    L -->|"lee el catálogo y descuenta stock"| P
    L -->|"guarda y consulta pedidos"| O
```

## Tabla `Productos`

Clave de partición: `producto_id` (cadena). Sin clave de ordenación.

| Campo | Tipo | Ejemplo |
| --- | --- | --- |
| `producto_id` | Cadena | `camiseta-001` |
| `nombre` | Cadena | `Camiseta básica` |
| `descripcion` | Cadena | `Camiseta de algodón` |
| `precio` | Número, en euros | `19.99` |
| `imagen` | Cadena, ruta dentro de la web | `img/camiseta-001.jpg` |
| `variantes` | Mapa, con una entrada por variante | ver abajo |

Cada variante es una combinación de color y talla con sus propias existencias:

| Campo | Tipo | Ejemplo |
| --- | --- | --- |
| `color` | Cadena | `negro` |
| `talla` | Cadena, también si es numérica | `M`, `42` |
| `stock` | Número entero, 0 o más | `8` |

Dentro de `variantes`, cada una se guarda con la clave `color#talla`:

```json
{
  "producto_id": "camiseta-001",
  "nombre": "Camiseta básica",
  "descripcion": "Camiseta de algodón",
  "precio": 19.99,
  "imagen": "img/camiseta-001.jpg",
  "variantes": {
    "negro#M": { "color": "negro", "talla": "M", "stock": 8 },
    "blanco#L": { "color": "blanco", "talla": "L", "stock": 5 }
  }
}
```

Reglas:

- La clave debe coincidir exactamente con los campos `color` y `talla`, incluidas mayúsculas y tildes.
- Una variante agotada se queda en el mapa con `stock` 0.

## Tabla `Pedidos`

Clave de partición: `pedido_id` (cadena). Sin clave de ordenación.

| Campo | Tipo | Ejemplo |
| --- | --- | --- |
| `pedido_id` | Cadena, UUID aleatorio | `3f2b8c1e-…` |
| `fecha` | Cadena, ISO 8601 en UTC | `2027-01-08T10:15:00+00:00` |
| `estado` | Cadena | `CONFIRMADO` |
| `productos` | Lista de mapas | `producto_id`, `nombre`, `color`, `talla`, `cantidad`, `precio_unitario` |
| `total` | Número, en euros | `39.98` |
| `pago` | Cadena | `simulado` |

- `nombre` y `precio_unitario` se copian del producto al hacer la compra.
- `estado` es `CONFIRMADO` si la API procesa el pedido en la misma petición. Si se usa la cola SQS, también puede ser `PENDIENTE` o `RECHAZADO`.
- No se guardan datos bancarios.

## Qué operación usa cada endpoint

| Endpoint | Operación en DynamoDB |
| --- | --- |
| `GET /productos` | `Scan` de `Productos` |
| `GET /productos/{id}` | `GetItem` de `Productos` |
| `POST /pedidos` | `GetItem` de cada producto y una transacción (`TransactWriteItems`) |
| `GET /pedidos/{id}` | `GetItem` de `Pedidos` |

`Scan` lee la tabla entera. Es aceptable aquí porque el catálogo es muy pequeño.

## Cómo descontar el stock sin vender de más

1. Leer cada producto y calcular el total con el precio de la tabla, nunca con el que envíe el navegador.
2. Formar la clave de la variante con el color y la talla pedidos, por ejemplo `negro#M`.
3. En una sola transacción, restar el stock y guardar el pedido.

La resta del stock usa estas expresiones, donde `#v` es la clave de la variante:

```text
Cambio:    SET variantes.#v.stock = variantes.#v.stock - :cantidad
Condición: variantes.#v.stock >= :cantidad
```

El pedido se guarda con la condición `attribute_not_exists(pedido_id)`, para no sobrescribir otro. La condición del stock también falla si el producto o la variante no existen.

Si la condición no se cumple, DynamoDB cancela la transacción completa: ni se descuenta stock ni se guarda el pedido. Si dos clientes compran a la vez la última unidad, solo uno lo consigue.

La función `comprar` de [comprobar_tablas.py](pruebas/comprobar_tablas.py) es un ejemplo que funciona.

### Si el pedido pasa por la cola SQS

`template.yaml` ya define `ColaPedidos`. Si se usa, el pedido se guarda primero como `PENDIENTE`. La Lambda que lee la cola hace la misma transacción, pero en lugar de crear el pedido cambia su estado a `CONFIRMADO` con la condición `estado = :pendiente`. Así, un mensaje repetido no descuenta stock dos veces.

## Avisos para el backend

- **Variantes:** la tabla las guarda como mapa y la API las devuelve como lista. Basta con `list(producto["variantes"].values())`. DynamoDB no garantiza el orden, así que hay que ordenarlas si la web lo necesita.
- **Choques entre compras:** si dos compras modifican a la vez la misma prenda, una puede cancelarse con el motivo `TransactionConflict`. No significa que falte stock: hay que reintentarla. La falta de stock llega como `ConditionalCheckFailed`.
- **Identificador:** el ejemplo de la API en el plan llama `id` al identificador, y la tabla lo llama `producto_id`. La Lambda tiene que convertirlo, o el equipo debe elegir un único nombre.
- **Varias variantes del mismo producto:** una transacción no admite dos operaciones sobre el mismo elemento. Si un pedido lleva la camiseta negra M y la blanca L, hay que restar las dos en un único `Update`. Si se repite la misma variante, hay que sumar antes las cantidades.
- **Números:** `boto3` devuelve los números como `Decimal` y `json.dumps` falla con ellos. Hay que convertirlos antes de responder. Al escribir ocurre al revés: `boto3` no acepta `float`.
- **Palabra reservada:** `total` no se puede escribir directamente en una expresión. Hay que usar un alias, como `#total`, en `ExpressionAttributeNames`.
