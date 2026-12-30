# Base de datos de Kami-setas: decisiones y justificación

La tienda guarda sus datos en dos tablas de Amazon DynamoDB, `Productos` y `Pedidos`. Este documento explica por qué se ha diseñado así, qué alternativas se descartaron y qué limitaciones tiene.

| Archivo | Contenido |
| --- | --- |
| [database-design.md](database-design.md) | Campos de cada tabla y avisos para el backend |
| [datos/productos.json](datos/productos.json) | Productos de prueba |
| [iam/politica-lambda.json](iam/politica-lambda.json) | Permisos mínimos de Lambda sobre las tablas |
| [pruebas/comprobar_tablas.py](pruebas/comprobar_tablas.py) | Lambda que comprueba el acceso a las tablas |

## De qué necesidades parte el diseño

En DynamoDB primero se decide qué consultas hará la aplicación y después se diseñan las tablas. El caso de uso principal es realizar un pedido:

| Paso del caso de uso | Qué necesita de la base de datos |
| --- | --- |
| Ver el catálogo | Leer todos los productos |
| Explorar una prenda | Leer un producto con sus tallas, colores y stock |
| Elegir talla, color y cantidad | El stock de esa variante |
| Usar el carrito | Nada: se guarda en el navegador |
| Confirmar el pedido | Restar el stock y guardar el pedido sin errores a medias |
| Consultar el pedido | Leer un pedido por su identificador |

Casi todos los accesos son por identificador. No hacen falta búsquedas complejas ni cruces entre tablas.

## Resumen de decisiones

| Decisión | Motivo principal | Alternativa descartada |
| --- | --- | --- |
| [DynamoDB](#1-dynamodb-en-lugar-de-una-base-de-datos-relacional) | Accesos por clave y sin servidores | Amazon RDS |
| [Dos tablas](#2-dos-tablas) | Productos y pedidos se usan de forma distinta | Una sola tabla, o una tercera para el stock |
| [Variantes dentro del producto](#3-variantes-dentro-del-producto) | Una lectura trae la ficha completa | Tabla `Stock` |
| [Variantes como mapa](#4-variantes-como-mapa-con-clave-colortalla) | Cada variante tiene una clave única | Lista |
| [Transacción con condiciones](#5-transacción-para-confirmar-el-pedido) | No vender lo que no hay | Leer el stock y restarlo después |
| [Copiar nombre y precio](#6-copiar-el-nombre-y-el-precio-en-el-pedido) | El pedido no cambia con el tiempo | Guardar solo el identificador |
| [Identificador aleatorio](#7-identificador-de-pedido-aleatorio) | Difícil de adivinar | Número correlativo |
| [Capacidad bajo demanda](#8-capacidad-bajo-demanda) | Uso bajo e irregular | Capacidad aprovisionada |
| [Permisos mínimos](#9-permisos-mínimos-para-lambda) | Limitar los daños de un error | Acceso completo a DynamoDB |

## Justificación

### 1. DynamoDB en lugar de una base de datos relacional

La aplicación lee y escribe por identificador, que es para lo que está pensado DynamoDB. Además encaja con Lambda: no hay servidores que mantener ni conexiones que gestionar.

**Alternativa:** Amazon RDS permitiría consultas más ricas, pero requiere una instancia, que se paga aunque nadie compre. Esas consultas no hacen falta aquí.

**A cambio:** los informes, como las ventas por mes, serían más difíciles de obtener. Quedan fuera del alcance.

### 2. Dos tablas

Los productos se leen mucho y cambian poco, salvo el stock. Los pedidos se crean de uno en uno y se consultan por su identificador. Separarlos hace el modelo fácil de entender y permite dar permisos distintos a cada tabla.

**Alternativa:** una sola tabla para todo es habitual en DynamoDB cuando hay que leer juntos datos relacionados. Aquí nunca se leen a la vez productos y pedidos, así que solo añadiría complejidad.

### 3. Variantes dentro del producto

La ficha de una prenda siempre muestra sus colores, tallas y existencias. Guardarlo todo junto permite obtenerlo con una sola lectura, y el catálogo y el inventario no pueden quedar desincronizados porque son el mismo dato.

**Alternativa:** una tabla `Stock` con un elemento por variante. Evitaría choques entre compras de tallas distintas de la misma prenda, pero obligaría a leer dos tablas y a unir los datos en Lambda.

**A cambio:** si dos personas compran a la vez la misma prenda, una de las operaciones puede tener que reintentarse, aunque pidan tallas diferentes. Con el tráfico de un prototipo es aceptable. Si la tienda creciera, este sería el primer punto a cambiar.

### 4. Variantes como mapa, con clave `color#talla`

El plan inicial proponía una lista y daba los campos como orientativos. Se cambió a un mapa por tres motivos:

- **No hay duplicados:** una clave como `negro#M` solo puede aparecer una vez en cada prenda.
- **Se accede directamente:** en una lista hay que buscar antes la posición de la variante.
- **El orden no importa:** en una lista, reordenar las variantes cambia la posición de cada una.

**A cambio:** la API debe convertir el mapa en la lista que espera la web. Es una línea de código.

### 5. Transacción para confirmar el pedido

Confirmar una compra implica restar el stock y guardar el pedido. Si solo se hiciera una de las dos cosas, habría pedidos sin stock descontado o stock descontado sin pedido. La transacción hace todo o nada.

Cada resta exige que haya unidades suficientes en ese mismo instante. Por eso, si dos clientes compran a la vez la última unidad, solo uno lo consigue.

**Alternativa:** leer el stock, comprobarlo en Lambda y restarlo después. Entre la lectura y la resta podría colarse otra compra y se vendería de más.

**A cambio:** una escritura transaccional consume el doble de capacidad que una normal. Con este volumen, la diferencia no es relevante.

El stock que ve el cliente es solo orientativo: no se reserva al añadirlo al carrito. La comprobación que cuenta es la de la transacción.

### 6. Copiar el nombre y el precio en el pedido

Un pedido debe mostrar lo que se compró y lo que costó en ese momento. Si solo guardara el identificador del producto, subir un precio cambiaría los pedidos antiguos.

El precio se toma siempre de la tabla `Productos`. El que envíe el navegador no se usa, porque el cliente podría modificarlo.

### 7. Identificador de pedido aleatorio

Sin inicio de sesión, quien conoce el identificador puede consultar el pedido. Con números correlativos bastaría con probar el siguiente para ver una compra ajena. Un UUID aleatorio es muy difícil de adivinar.

Además, el pedido solo se guarda si su identificador no existe, para no sobrescribir otra compra.

### 8. Capacidad bajo demanda

El uso será bajo e irregular: algunas pruebas y la demostración. Bajo demanda se paga por petición y no hay que calcular la capacidad de antemano. La aprovisionada conviene más cuando el tráfico es constante y previsible.

## Qué se ha dejado fuera

| Elemento | Motivo |
| --- | --- |
| Datos bancarios | El pago es simulado |
| Tabla de carritos | El carrito se guarda en el navegador |
| Tabla de clientes | El inicio de sesión con Cognito es opcional. Si se añade, bastará con un campo `cliente_id` en `Pedidos` y un índice para buscar por él |
| Índices secundarios | Ninguna consulta actual los necesita |

## Limitaciones conocidas

- **El catálogo se lee entero** con `Scan`. Vale para unas pocas prendas; con miles habría que paginar o usar índices.
- **Un doble clic al confirmar** puede crear dos pedidos, porque cada petición genera un identificador nuevo. La web debe desactivar el botón tras el primer clic.
- **Un pedido puede tener como máximo 99 productos distintos**, porque una transacción admite 100 operaciones y una es el propio pedido.

## Qué se ha comprobado

Estas pruebas se hicieron con DynamoDB Local, la versión de DynamoDB que se ejecuta en un ordenador. Falta repetir la comprobación en AWS con la [guía](guia-aws.md).

| Prueba | Resultado |
| --- | --- |
| Compra con stock suficiente | Se guarda el pedido y se resta el stock |
| Compra sin stock suficiente | Se rechaza y el stock no cambia |
| Ocho compras simultáneas de la última unidad | Una aceptada, siete rechazadas y stock final 0 |
| Producto o variante que no existe | Se rechaza |
| Pedido con un identificador ya usado | Se rechaza y no sobrescribe el anterior |
