import json
import os
from decimal import Decimal

import boto3

productos = boto3.resource("dynamodb").Table(os.environ.get("TABLA_PRODUCTOS", "Productos"))


def numero(valor):
    # DynamoDB devuelve los números como Decimal y json no los entiende
    if isinstance(valor, Decimal):
        return int(valor) if valor == int(valor) else float(valor)
    raise TypeError


def responder(codigo, cuerpo):
    return {
        "statusCode": codigo,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(cuerpo, default=numero),
    }


def preparar(producto):
    # La tabla guarda las variantes como mapa y la web las necesita como lista
    variantes = sorted(producto["variantes"].values(), key=lambda v: (v["color"], v["talla"]))
    return {**producto, "variantes": variantes}


def handler(event, context):
    producto_id = (event.get("pathParameters") or {}).get("id")

    if producto_id is None:
        lista = sorted(productos.scan()["Items"], key=lambda p: p["producto_id"])
        return responder(200, [preparar(p) for p in lista])

    producto = productos.get_item(Key={"producto_id": producto_id}).get("Item")
    if producto is None:
        return responder(404, {"error": "Producto no encontrado"})
    return responder(200, preparar(producto))
