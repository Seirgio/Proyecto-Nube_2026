# Backend de Kami-setas

## Qué he usado

Todo es serverless, así que no hay ningún servidor que mantener:

- **API Gateway** recibe las peticiones que llegan desde la web.
- **Lambda** (con Python 3.12) ejecuta el código. Tengo tres funciones.
- **DynamoDB** guarda los productos y los pedidos.
- **SQS** es la cola por la que pasan los pedidos antes de confirmarse.

La infraestructura está definida en `template.yaml` con AWS SAM, de forma que se puede crear todo de una vez sin ir haciéndolo a mano en la consola.

```mermaid
flowchart LR
    W["Web"] --> A["API Gateway"]
    A --> C["Lambda catálogo"]
    A --> P["Lambda pedidos"]
    C --> TP[("Productos")]
    P --> TP
    P --> TO[("Pedidos")]
    P --> Q["Cola de pedidos"]
    Q --> R["Lambda procesar"]
    R --> TP
    R --> TO
    Q -->|"si falla 3 veces"| E["Cola de errores"]
```

## Cómo está organizado

```text
template.yaml              toda la infraestructura
backend/catalogo/app.py    consultar productos
backend/pedidos/app.py     crear y consultar pedidos
backend/procesar/app.py    confirmar los pedidos de la cola
```

En `template.yaml`, además de las funciones, creo las dos tablas (`Productos` y `Pedidos`), las dos colas y un bucket de S3 pensado para la web, que de momento está vacío y sin configurar.

Las funciones usan el rol `LabRole`, que es el que ya viene en la cuenta del laboratorio. También he activado CORS, porque si no el navegador no deja que la web llame a la API.

## La API

| Ruta | Qué hace |
| --- | --- |
| `GET /productos` | Devuelve todo el catálogo |
| `GET /productos/{id}` | Devuelve un producto |
| `POST /pedidos` | Crea un pedido |
| `GET /pedidos/{id}` | Consulta cómo va un pedido |

### Catálogo

Es la parte más sencilla. La función lee la tabla de productos y devuelve lo que encuentra, o un error 404 si se pide un producto que no existe.

Aquí hay dos detalles que tuve que tener en cuenta:

- En la tabla, las variantes (cada combinación de color y talla) se guardan como un mapa, con claves del tipo `negro#M`. Antes de responder las convierto en una lista ordenada, que es más cómoda para la web.
- DynamoDB devuelve los números en un formato (`Decimal`) que `json` no sabe convertir, así que los paso a números normales.

### Crear un pedido

La web tiene que enviar algo así:

```json
{
  "productos": [
    { "producto_id": "camiseta-001", "color": "negro", "talla": "M", "cantidad": 2 }
  ]
}
```

Y la API responde:

```json
{ "pedido_id": "un-identificador", "estado": "PENDIENTE", "total": 39.98 }
```

Antes de guardar nada compruebo que el pedido esté bien escrito, que las cantidades sean números enteros positivos y que cada producto exista en ese color y talla. Si algo falla, devuelvo un error 400. Si la misma variante viene repetida, sumo las cantidades, y no admito más de 50 líneas distintas.

El precio lo cojo siempre de la tabla y nunca de lo que mande el navegador, porque eso lo podría cambiar cualquiera. También copio el nombre y el precio dentro del pedido, para que no cambie si más adelante se modifica el producto.

El identificador del pedido es aleatorio (un UUID). Como no hay inicio de sesión, así no se pueden adivinar los pedidos de otras personas probando números seguidos.

## Cómo se confirma un pedido

Los pedidos no se confirman en el momento:

1. La función de pedidos lo guarda como `PENDIENTE` y manda su identificador a la cola.
2. La cola activa la función de procesar.
3. Esta resta el stock y cambia el estado a `CONFIRMADO`. Si no queda stock suficiente, lo deja como `RECHAZADO`.

Por eso, que `POST /pedidos` responda bien no significa que la compra esté hecha. Hay que consultar después el pedido con `GET /pedidos/{id}`.

La resta del stock y el cambio de estado van en una **transacción**: o se hace todo o no se hace nada. Además, solo se resta si en ese momento quedan unidades, así que dos personas no pueden llevarse la última a la vez.

Otros casos que he tenido en cuenta:

- **Un mensaje llega repetido:** solo proceso pedidos que sigan en `PENDIENTE`, así que el stock no se descuenta dos veces.
- **Varias tallas o colores del mismo producto:** DynamoDB no deja modificar dos veces el mismo elemento en una transacción, así que las junto en una sola operación.
- **Algo falla de forma puntual:** la cola lo reintenta y, si falla tres veces, el mensaje pasa a la cola de errores.

## Cómo desplegarlo

Hace falta tener AWS CLI, SAM CLI y Python 3.12, y las credenciales del laboratorio configuradas. Desde la carpeta del proyecto:

```powershell
sam build
```

```powershell
sam deploy --guided
```

Al terminar aparece `ApiUrl`, que es la dirección de la API. Las tablas se crean vacías, así que hay que cargar los productos antes de probar.
