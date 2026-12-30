import json
import os
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import boto3

dynamodb = boto3.resource("dynamodb")
productos = dynamodb.Table(os.environ.get("TABLA_PRODUCTOS", "Productos"))
pedidos = dynamodb.Table(os.environ.get("TABLA_PEDIDOS", "Pedidos"))
sqs = boto3.client("sqs")


def numero(valor):
    if isinstance(valor, Decimal):
        return int(valor) if valor == int(valor) else float(valor)
    raise TypeError


def responder(codigo, cuerpo):
    return {
        "statusCode": codigo,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(cuerpo, default=numero),
    }


def leer_lineas(cuerpo):
    """Valida lo que envía la web y junta las líneas repetidas."""
    datos = json.loads(cuerpo or "")
    cantidades = {}
    for linea in datos["productos"]:
        clave = (linea["producto_id"], linea["color"], linea["talla"])
        cantidad = linea["cantidad"]
        if not all(isinstance(texto, str) and texto for texto in clave):
            raise ValueError
        if type(cantidad) is not int or cantidad < 1:
            raise ValueError
        cantidades[clave] = cantidades.get(clave, 0) + cantidad
    if not cantidades or len(cantidades) > 50:
        raise ValueError
    return cantidades


def crear(event):
    try:
        cantidades = leer_lineas(event.get("body"))
    except (ValueError, KeyError, TypeError):
        return responder(400, {"error": "El pedido no está bien escrito"})

    lineas = []
    total = Decimal("0")
    for (producto_id, color, talla), cantidad in cantidades.items():
        producto = productos.get_item(Key={"producto_id": producto_id}).get("Item")
        if producto is None or f"{color}#{talla}" not in producto["variantes"]:
            return responder(400, {"error": f"No existe {producto_id} en color {color} y talla {talla}"})
        # El precio sale de la tabla, nunca de lo que diga el navegador
        lineas.append({
            "producto_id": producto_id,
            "nombre": producto["nombre"],
            "color": color,
            "talla": talla,
            "cantidad": cantidad,
            "precio_unitario": producto["precio"],
        })
        total += producto["precio"] * cantidad

    pedido = {
        "pedido_id": str(uuid.uuid4()),
        "fecha": datetime.now(timezone.utc).isoformat(),
        "estado": "PENDIENTE",
        "productos": lineas,
        "total": total,
        "pago": "simulado",
    }
    pedidos.put_item(Item=pedido, ConditionExpression="attribute_not_exists(pedido_id)")
    sqs.send_message(
        QueueUrl=os.environ["COLA_URL"],
        MessageBody=json.dumps({"pedido_id": pedido["pedido_id"]}),
    )
    return responder(201, {"pedido_id": pedido["pedido_id"], "estado": "PENDIENTE", "total": total})


def consultar(pedido_id):
    pedido = pedidos.get_item(Key={"pedido_id": pedido_id}, ConsistentRead=True).get("Item")
    if pedido is None:
        return responder(404, {"error": "Pedido no encontrado"})
    return responder(200, pedido)


def handler(event, context):
    pedido_id = (event.get("pathParameters") or {}).get("id")
    if pedido_id is None:
        return crear(event)
    return consultar(pedido_id)
