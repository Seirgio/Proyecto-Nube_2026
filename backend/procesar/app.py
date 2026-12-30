import json
import os

import boto3

TABLA_PRODUCTOS = os.environ.get("TABLA_PRODUCTOS", "Productos")
TABLA_PEDIDOS = os.environ.get("TABLA_PEDIDOS", "Pedidos")

dynamodb = boto3.resource("dynamodb")
pedidos = dynamodb.Table(TABLA_PEDIDOS)
cliente = dynamodb.meta.client


def restas_de_stock(lineas):
    """Una operación por producto: DynamoDB no deja tocar dos veces el mismo."""
    por_producto = {}
    for linea in lineas:
        por_producto.setdefault(linea["producto_id"], []).append(linea)

    operaciones = []
    for producto_id, suyas in por_producto.items():
        cambios, condiciones, nombres, valores = [], [], {}, {}
        for i, linea in enumerate(suyas):
            nombres[f"#v{i}"] = f"{linea['color']}#{linea['talla']}"
            valores[f":c{i}"] = linea["cantidad"]
            cambios.append(f"variantes.#v{i}.stock = variantes.#v{i}.stock - :c{i}")
            condiciones.append(f"variantes.#v{i}.stock >= :c{i}")
        operaciones.append({"Update": {
            "TableName": TABLA_PRODUCTOS,
            "Key": {"producto_id": producto_id},
            "UpdateExpression": "SET " + ", ".join(cambios),
            "ConditionExpression": " AND ".join(condiciones),
            "ExpressionAttributeNames": nombres,
            "ExpressionAttributeValues": valores,
        }})
    return operaciones


def cambio_de_estado(pedido_id, estado):
    # Solo cambia si sigue PENDIENTE: así un mensaje repetido no hace nada
    return {
        "TableName": TABLA_PEDIDOS,
        "Key": {"pedido_id": pedido_id},
        "UpdateExpression": "SET estado = :nuevo",
        "ConditionExpression": "estado = :pendiente",
        "ExpressionAttributeValues": {":nuevo": estado, ":pendiente": "PENDIENTE"},
    }


def procesar(pedido_id):
    pedido = pedidos.get_item(Key={"pedido_id": pedido_id}, ConsistentRead=True).get("Item")
    if pedido is None or pedido["estado"] != "PENDIENTE":
        return

    operaciones = restas_de_stock(pedido["productos"])
    operaciones.append({"Update": cambio_de_estado(pedido_id, "CONFIRMADO")})
    try:
        cliente.transact_write_items(TransactItems=operaciones)
    except cliente.exceptions.TransactionCanceledException as error:
        motivos = [m["Code"] for m in error.response["CancellationReasons"]]
        if motivos[-1] == "ConditionalCheckFailed":
            return  # otro mensaje igual ya lo procesó
        if "ConditionalCheckFailed" not in motivos[:-1]:
            raise  # fallo pasajero: la cola lo vuelve a intentar
        cliente.update_item(**cambio_de_estado(pedido_id, "RECHAZADO"))


def handler(event, context):
    for mensaje in event["Records"]:
        procesar(json.loads(mensaje["body"])["pedido_id"])
