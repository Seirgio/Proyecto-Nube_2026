"""Lambda de comprobación: ¿puede Lambda leer y escribir en las tablas?

Se pega en la consola de Lambda y se ejecuta con el botón "Test".
No es parte de la tienda. Compra una unidad de prueba, comprueba que sin
stock no se vende y devuelve la unidad al terminar. Cada ejecución deja en
Pedidos una fila cuyo identificador empieza por "prueba-".
"""

import uuid
from datetime import datetime, timezone

import boto3

PRODUCTO_ID = "camiseta-001"
COLOR = "negro"
TALLA = "M"
VARIANTE = f"{COLOR}#{TALLA}"

dynamodb = boto3.resource("dynamodb")
cliente = dynamodb.meta.client
productos = dynamodb.Table("Productos")
pedidos = dynamodb.Table("Pedidos")


def leer_producto():
    respuesta = productos.get_item(
        Key={"producto_id": PRODUCTO_ID}, ConsistentRead=True
    )
    return respuesta["Item"]


def leer_stock():
    return leer_producto()["variantes"][VARIANTE]["stock"]


def comprar(producto, cantidad, pedido_id):
    """Descuenta el stock y guarda el pedido: se hacen las dos cosas o ninguna."""
    cliente.transact_write_items(
        TransactItems=[
            {
                "Update": {
                    "TableName": "Productos",
                    "Key": {"producto_id": PRODUCTO_ID},
                    "UpdateExpression": "SET variantes.#v.stock = variantes.#v.stock - :cantidad",
                    "ConditionExpression": "variantes.#v.stock >= :cantidad",
                    "ExpressionAttributeNames": {"#v": VARIANTE},
                    "ExpressionAttributeValues": {":cantidad": cantidad},
                }
            },
            {
                "Put": {
                    "TableName": "Pedidos",
                    "ConditionExpression": "attribute_not_exists(pedido_id)",
                    "Item": {
                        "pedido_id": pedido_id,
                        "fecha": datetime.now(timezone.utc).isoformat(),
                        "estado": "CONFIRMADO",
                        "productos": [
                            {
                                "producto_id": PRODUCTO_ID,
                                "nombre": producto["nombre"],
                                "color": COLOR,
                                "talla": TALLA,
                                "cantidad": cantidad,
                                "precio_unitario": producto["precio"],
                            }
                        ],
                        "total": producto["precio"] * cantidad,
                        "pago": "simulado",
                    },
                }
            },
        ]
    )


def motivos_de_rechazo(producto, cantidad, pedido_id):
    """Intenta comprar. Devuelve los motivos si se rechaza o None si se acepta."""
    try:
        comprar(producto, cantidad, pedido_id)
    except cliente.exceptions.TransactionCanceledException as error:
        return [motivo["Code"] for motivo in error.response["CancellationReasons"]]
    return None


def devolver(cantidad):
    productos.update_item(
        Key={"producto_id": PRODUCTO_ID},
        UpdateExpression="SET variantes.#v.stock = variantes.#v.stock + :cantidad",
        ExpressionAttributeNames={"#v": VARIANTE},
        ExpressionAttributeValues={":cantidad": cantidad},
    )


def comprobar(condicion, mensaje):
    if not condicion:
        raise RuntimeError(f"FALLO: {mensaje}")
    print(f"OK: {mensaje}")


def lambda_handler(event, context):
    catalogo = productos.scan()["Items"]
    comprobar(catalogo, f"Lambda lee Productos ({len(catalogo)} productos)")

    producto = leer_producto()
    stock_inicial = leer_stock()
    comprobar(stock_inicial >= 2, f"hay stock para la prueba ({stock_inicial})")

    pedido_id = f"prueba-{uuid.uuid4()}"
    comprar(producto, 1, pedido_id)
    try:
        comprobar(leer_stock() == stock_inicial - 1, "la compra descuenta una unidad")
        pedido = pedidos.get_item(
            Key={"pedido_id": pedido_id}, ConsistentRead=True
        ).get("Item")
        comprobar(pedido is not None, "Lambda escribe y lee Pedidos")
        comprobar(
            motivos_de_rechazo(producto, 1_000_000, f"prueba-{uuid.uuid4()}")
            == ["ConditionalCheckFailed", "None"],
            "una compra sin stock suficiente se rechaza",
        )
        comprobar(
            motivos_de_rechazo(producto, 1, pedido_id)
            == ["None", "ConditionalCheckFailed"],
            "un pedido existente no se sobrescribe",
        )
        comprobar(
            leer_stock() == stock_inicial - 1,
            "las compras rechazadas no cambian el stock",
        )
    finally:
        devolver(1)

    comprobar(leer_stock() == stock_inicial, "el stock queda como al principio")
    return {"resultado": "TODO CORRECTO"}
