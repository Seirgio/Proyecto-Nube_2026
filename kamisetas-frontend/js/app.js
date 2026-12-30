// js/app.js
let carrito = JSON.parse(localStorage.getItem('kamisetas_carrito')) || [];
let favoritos = JSON.parse(localStorage.getItem('kamisetas_favoritos')) || [];
let categoriaActiva = 'todas';
let cuponAplicado = null;
let textoBusqueda = '';
let ordenActual = 'relevancia';
const ENVIO_UMBRAL = 40;
const COSTE_ENVIO = 3.99;
const CUPONES = { KAMI10: 0.10, NUBE20: 0.20 };

function formatearPrecio(n) {
  return n.toFixed(2).replace('.', ',') + ' €';
}

function mostrarToast(mensaje) {
  const toast = document.getElementById('toast');
  toast.textContent = mensaje;
  toast.classList.add('visible');
  clearTimeout(window._toastTimeout);
  window._toastTimeout = setTimeout(() => {
    toast.classList.remove('visible');
  }, 1800);
}

function animarBadgeCarrito() {
  const badge = document.getElementById('contador-carrito');
  badge.classList.remove('rebote');
  void badge.offsetWidth;
  badge.classList.add('rebote');
}

/* ---------- Carrito ---------- */
function anadirAlCarrito(idProducto, talla, cantidad = 1) {
  const producto = PRODUCTOS.find(p => p.id === idProducto);
  const clave = `${idProducto}-${talla}`;
  const existente = carrito.find(item => item.clave === clave);

  if (existente) {
    existente.cantidad += cantidad;
  } else {
    carrito.push({
      clave, id: idProducto, nombre: producto.nombre,
      precio: producto.precio, talla, cantidad
    });
  }
  guardarCarrito();
  renderizarCarrito();
  animarBadgeCarrito();
  mostrarToast(`${producto.nombre} añadida al carrito`);
}

function eliminarDelCarrito(clave) {
  carrito = carrito.filter(item => item.clave !== clave);
  guardarCarrito();
  renderizarCarrito();
}

function cambiarCantidad(clave, delta) {
  const item = carrito.find(i => i.clave === clave);
  if (!item) return;
  item.cantidad += delta;
  if (item.cantidad <= 0) {
    carrito = carrito.filter(i => i.clave !== clave);
  }
  guardarCarrito();
  renderizarCarrito();
}

function guardarCarrito() {
  localStorage.setItem('kamisetas_carrito', JSON.stringify(carrito));
}

function calcularSubtotal() {
  return carrito.reduce((s, i) => s + i.precio * i.cantidad, 0);
}

function calcularTotales() {
  const subtotal = calcularSubtotal();
  const descuento = cuponAplicado ? subtotal * CUPONES[cuponAplicado] : 0;
  const envio = (subtotal === 0 || subtotal - descuento >= ENVIO_UMBRAL) ? 0 : COSTE_ENVIO;
  return { subtotal, descuento, envio, total: subtotal - descuento + envio };
}

function renderizarCarrito() {
  const lista = document.getElementById('lista-carrito');
  const contador = document.getElementById('contador-carrito');

    lista.innerHTML = carrito.map(item => {
    const prod = PRODUCTOS.find(p => p.id === item.id);
    const img = prod ? prod.imagen : '';
    return `
    <li>
      <div class="carrito-item-con-img">
        <img src="${img}" alt="${item.nombre}">
        <div class="item-fila" style="flex:1">
          <span>${item.nombre} (${item.talla})</span>
          <span>${formatearPrecio(item.precio * item.cantidad)}</span>
        </div>
      </div>
      <div class="item-sub">
        <div class="controles-cantidad">
          <button onclick="cambiarCantidad('${item.clave}', -1)">−</button>
          <span>${item.cantidad}</span>
          <button onclick="cambiarCantidad('${item.clave}', 1)">+</button>
        </div>
        <button class="btn-eliminar" onclick="eliminarDelCarrito('${item.clave}')">Eliminar</button>
      </div>
    </li>`;
  }).join('');

  // Actualizar contador del título
  const totalUnidades = carrito.reduce((s, i) => s + i.cantidad, 0);
  const tituloCount = document.getElementById('titulo-carrito-count');
  if (tituloCount) tituloCount.textContent = `(${totalUnidades})`;

  const { subtotal, descuento, envio, total } = calcularTotales();

  document.getElementById('subtotal-carrito').textContent = formatearPrecio(subtotal);
  document.getElementById('envio-carrito').textContent = formatearPrecio(envio);
  document.getElementById('total-carrito').textContent = `Total: ${formatearPrecio(total)}`;
  contador.textContent = carrito.reduce((s, i) => s + i.cantidad, 0);

  const lineaDesc = document.getElementById('linea-descuento');
  if (descuento > 0) {
    lineaDesc.style.display = 'flex';
    document.getElementById('descuento-carrito').textContent = '-' + formatearPrecio(descuento);
  } else {
    lineaDesc.style.display = 'none';
  }

  const texto = document.getElementById('texto-envio');
  const barra = document.getElementById('barra-envio');
  if (subtotal === 0) {
    texto.textContent = 'Añade productos para calcular el envío';
    barra.style.width = '0%';
  } else if (subtotal >= ENVIO_UMBRAL) {
    texto.textContent = '🎉 ¡Tienes envío gratis!';
    barra.style.width = '100%';
  } else {
    const falta = ENVIO_UMBRAL - subtotal;
    texto.textContent = `Te faltan ${formatearPrecio(falta)} para el envío gratis`;
    barra.style.width = `${(subtotal / ENVIO_UMBRAL) * 100}%`;
  }

  
}


/* ---------- Favoritos ---------- */
function toggleFavorito(idProducto) {
  if (favoritos.includes(idProducto)) {
    favoritos = favoritos.filter(id => id !== idProducto);
    mostrarToast('Eliminado de favoritos');
  } else {
    favoritos.push(idProducto);
    mostrarToast('Añadido a favoritos');
  }
  localStorage.setItem('kamisetas_favoritos', JSON.stringify(favoritos));
  renderizarProductos();
  actualizarContadorFavoritos();
  renderizarFavoritos();
}

function actualizarContadorFavoritos() {
  document.getElementById('contador-favoritos').textContent = favoritos.length;
}

/* ---------- Productos ---------- */
function seleccionarTalla(idProducto, talla, boton) {
  const tarjeta = boton.closest('.tarjeta-producto, .quick-view-info');
  tarjeta.querySelectorAll('.talla').forEach(b => b.classList.remove('activa'));
  boton.classList.add('activa');
  tarjeta.dataset.talla = talla;
}

function obtenerProductosFiltrados() {
  let lista = PRODUCTOS.slice();

  if (categoriaActiva !== 'todas') {
    lista = lista.filter(p => p.categoria === categoriaActiva);
  }

  if (textoBusqueda) {
    const q = textoBusqueda.toLowerCase();
    lista = lista.filter(p =>
      p.nombre.toLowerCase().includes(q) ||
      p.categoria.toLowerCase().includes(q)
    );
  }

  switch (ordenActual) {
    case 'precio-asc': lista.sort((a,b) => a.precio - b.precio); break;
    case 'precio-desc': lista.sort((a,b) => b.precio - a.precio); break;
    case 'nombre-asc': lista.sort((a,b) => a.nombre.localeCompare(b.nombre)); break;
    case 'valoracion': lista.sort((a,b) => b.valoracion - a.valoracion); break;
  }

  return lista;
}

function pintarEstrellas(valor) {
  const llenas = Math.round(valor);
  return '★'.repeat(llenas) + '☆'.repeat(5 - llenas);
}

function renderizarProductos() {
  const rejilla = document.getElementById('rejilla-productos');
  const filtrados = obtenerProductosFiltrados();

  if (filtrados.length === 0) {
    rejilla.innerHTML = `<p class="sin-resultados">No se encontraron camisetas con esos filtros.</p>`;
    return;
  }

  rejilla.innerHTML = filtrados.map(p => {
    const esFav = favoritos.includes(p.id);
    const agotado = p.stock === 0;
    const ultimas = p.stock > 0 && p.stock < 10;

    return `
    <div class="tarjeta-producto" data-talla="${p.tallas[0]}">
      <div class="img-wrap">
        <img src="${p.imagen}" alt="${p.nombre}" onclick="abrirQuickView(${p.id})" style="cursor:pointer">
        <span class="etiqueta-categoria">${p.categoria}</span>
        <button class="btn-fav ${esFav ? 'activo' : ''}" onclick="event.stopPropagation(); toggleFavorito(${p.id})">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="${esFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
        </button>
        ${ultimas ? '<span class="badge-stock">Últimas unidades</span>' : ''}
      </div>
            <h3>${p.nombre}</h3>
      <div class="valoracion">
        <span class="estrellas">${pintarEstrellas(p.valoracion)}</span>
        <span>${p.valoracion.toFixed(1).replace('.', ',')}</span>
      </div>
      <p class="precio">${formatearPrecio(p.precio)}</p>
      <div class="tallas">
        ${p.tallas.map((t, i) => `
          <button class="talla ${i === 0 ? 'activa' : ''}"
            onclick="seleccionarTalla(${p.id}, '${t}', this)">${t}</button>
        `).join('')}
      </div>
      <button class="btn-primario ${agotado ? 'btn-agotado' : ''}"
        ${agotado ? 'disabled' : ''}
        onclick="anadirAlCarrito(${p.id}, this.closest('.tarjeta-producto').dataset.talla)">
        ${agotado ? 'Agotado' : 'Añadir al carrito'}
      </button>
    </div>
  `;
  }).join('');
}

/* ---------- Quick-view ---------- */
function abrirQuickView(idProducto) {
  const p = PRODUCTOS.find(x => x.id === idProducto);
  if (!p) return;
  const esFav = favoritos.includes(p.id);

  document.getElementById('quick-view-contenido').innerHTML = `
    <div class="quick-view-img">
      <img src="${p.imagen}" alt="${p.nombre}">
    </div>
    <div class="quick-view-info" data-talla="${p.tallas[0]}">
      <span class="etiqueta-categoria">${p.categoria}</span>
      <h2>${p.nombre}</h2>
      <p class="quick-view-precio">${formatearPrecio(p.precio)}</p>
      <p class="quick-view-desc">${p.descripcion}</p>
      <p class="quick-view-stock ${p.stock === 0 ? 'agotado' : ''}">
        ${p.stock === 0 ? 'Sin stock' : `Stock disponible: ${p.stock} unidades`}
      </p>
      <div class="tallas">
        ${p.tallas.map((t, i) => `
          <button class="talla ${i === 0 ? 'activa' : ''}"
            onclick="seleccionarTalla(${p.id}, '${t}', this)">${t}</button>
        `).join('')}
      </div>
      <div class="cantidad-selector">
        <button onclick="cambiarCantidadQuick(-1)">−</button>
        <span id="quick-cantidad">1</span>
        <button onclick="cambiarCantidadQuick(1)">+</button>
      </div>
      <button class="btn-primario btn-bloque" ${p.stock === 0 ? 'disabled' : ''}
        onclick="anadirDesdeQuick(${p.id})">
        ${p.stock === 0 ? 'Agotado' : 'Añadir al carrito'}
      </button>
      <button class="btn-secundario btn-bloque" style="margin-top:8px"
        onclick="toggleFavorito(${p.id})">
        ${esFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
      </button>
    </div>
  `;
  window._quickCantidad = 1;
  document.getElementById('modal-producto').classList.add('visible');
}

function cambiarCantidadQuick(delta) {
  window._quickCantidad = Math.max(1, window._quickCantidad + delta);
  document.getElementById('quick-cantidad').textContent = window._quickCantidad;
}

function anadirDesdeQuick(idProducto) {
  const info = document.querySelector('.quick-view-info');
  const talla = info.dataset.talla;
  anadirAlCarrito(idProducto, talla, window._quickCantidad);
  cerrarQuickView();
  abrirCarrito();
}

function cerrarQuickView() {
  document.getElementById('modal-producto').classList.remove('visible');
}

/* ---------- Carrito lateral ---------- */
function abrirCarrito() {
    cerrarFavoritos();
  document.getElementById('panel-carrito').classList.add('abierto');
  document.getElementById('fondo-carrito').classList.add('visible');
}
function cerrarCarrito() {

  document.getElementById('panel-carrito').classList.remove('abierto');
  document.getElementById('fondo-carrito').classList.remove('visible');
}

/* ---------- Cupón ---------- */
function aplicarCupon() {
  const input = document.getElementById('input-cupon');
  const msg = document.getElementById('mensaje-cupon');
  const codigo = input.value.trim().toUpperCase();
  if (!codigo) { msg.textContent = ''; msg.className = 'mensaje-cupon'; return; }
  if (CUPONES[codigo]) {
    cuponAplicado = codigo;
    msg.textContent = `Cupón ${codigo} aplicado (-${CUPONES[codigo] * 100}%)`;
    msg.className = 'mensaje-cupon ok';
  } else {
    cuponAplicado = null;
    msg.textContent = 'Cupón no válido';
    msg.className = 'mensaje-cupon error';
  }
  renderizarCarrito();
}

/* ---------- Confirmar pedido ---------- */
function confirmarPedido() {
  if (carrito.length === 0) {
    alert('Tu carrito está vacío. Añade alguna prenda antes de confirmar.');
    return;
  }
  const { total } = calcularTotales();
  document.getElementById('checkout-total').textContent = `Total a pagar: ${formatearPrecio(total)}`;
  document.getElementById('modal-checkout').classList.add('visible');
}

function cerrarCheckout() {
  document.getElementById('modal-checkout').classList.remove('visible');
}

function procesarCheckout(e) {
  e.preventDefault();

  const nombre = document.getElementById('checkout-nombre').value.trim();
  const email = document.getElementById('checkout-email').value.trim();
  const direccion = document.getElementById('checkout-direccion').value.trim();
  if (!nombre || !email || !direccion) return;

  const { total } = calcularTotales();
  const numeroPedido = 'KAM-' + Math.floor(100000 + Math.random() * 900000);
  const unidades = carrito.reduce((s, i) => s + i.cantidad, 0);

  document.getElementById('modal-numero').textContent = `Pedido ${numeroPedido}`;
  document.getElementById('modal-resumen').textContent =
    `${unidades} artículo${unidades > 1 ? 's' : ''} · Total ${formatearPrecio(total)}`;
  document.querySelector('.modal-nota').textContent =
    `Hemos enviado la confirmación a ${email}.`;

  cerrarCheckout();
  document.getElementById('modal-confirmacion').classList.add('visible');

  carrito = [];
  cuponAplicado = null;
  guardarCarrito();
  renderizarCarrito();
  cerrarCarrito();
}

function cerrarModal() {
  document.getElementById('modal-confirmacion').classList.remove('visible');
}

/* ---------- Modal info (footer) ---------- */
const INFO_MODALES = {
  'guia-tallas': {
    titulo: 'Guía de tallas',
    html: `
      <p>Medidas aproximadas en centímetros:</p>
      <table>
        <tr><th>Talla</th><th>Pecho</th><th>Largo</th></tr>
        <tr><td>S</td><td>88–94</td><td>68</td></tr>
        <tr><td>M</td><td>94–100</td><td>70</td></tr>
        <tr><td>L</td><td>100–106</td><td>72</td></tr>
        <tr><td>XL</td><td>106–112</td><td>74</td></tr>
      </table>`
  },
  'envios': {
    titulo: 'Envíos',
    html: `<p>Envío estándar: 3,99 € (24/48 h).</p><p>Envío gratis en pedidos superiores a 40 €.</p><p>También enviamos a Baleares y Canarias con coste adicional.</p>`
  },
  'devoluciones': {
    titulo: 'Devoluciones',
    html: `<p>Dispones de 30 días desde la recepción para devolver o cambiar tu pedido.</p><p>El proceso es 100% online y gratuito. Escríbenos a hola@kamisetas.es.</p>`
  },
  'aviso-legal': {
    titulo: 'Aviso legal',
    html: `<p>Kamisetas es una tienda online ficticia creada como proyecto académico de la asignatura Sistemas y Servicios en la Nube.</p><p>Titular: equipo Kamisetas · Curso 2026/2027.</p>`
  },
  'privacidad': {
    titulo: 'Política de privacidad',
    html: `<p>Los datos introducidos en esta demo se almacenan únicamente en el navegador (localStorage) y no se envían a ningún servidor.</p>`
  },
  'cookies': {
    titulo: 'Política de cookies',
    html: `<p>Esta demo utiliza almacenamiento local del navegador para recordar el carrito, los favoritos y las preferencias de popups. No se usan cookies de terceros.</p>`
  }
};

function abrirModalInfo(clave) {
  const info = INFO_MODALES[clave];
  if (!info) return;
  document.getElementById('modal-info-contenido').innerHTML = `
    <h2>${info.titulo}</h2>
    ${info.html}
  `;
  document.getElementById('modal-info').classList.add('visible');
}

function cerrarModalInfo() {
  document.getElementById('modal-info').classList.remove('visible');
}

/* ---------- Popup promocional ---------- */
function mostrarPopupPromo() {
  const oculto = localStorage.getItem('kamisetas_popup_oculto');
  if (oculto === '1') return;
  setTimeout(() => {
    document.getElementById('popup-promo').classList.add('visible');
  }, 900);
}

function cerrarPopupPromo() {
  document.getElementById('popup-promo').classList.remove('visible');
  const noMostrar = document.getElementById('no-mostrar-popup');
  if (noMostrar && noMostrar.checked) {
    localStorage.setItem('kamisetas_popup_oculto', '1');
  }
}

/* ---------- Barra promo rotativa ---------- */
const MENSAJES_PROMO = [
  'Envío gratis en pedidos superiores a 40 €',
  'Usa el código KAMI10 y ahorra un 10%',
  'Devoluciones gratuitas durante 30 días'
];
let promoIndex = 0;
function rotarPromo() {
  const el = document.getElementById('texto-promo-rotativo');
  if (!el) return;
  el.classList.add('fade');
  setTimeout(() => {
    promoIndex = (promoIndex + 1) % MENSAJES_PROMO.length;
    el.textContent = MENSAJES_PROMO[promoIndex];
    el.classList.remove('fade');
  }, 350);
}
setInterval(rotarPromo, 4000);

/* ---------- Scroll to top ---------- */
function actualizarBotonTop() {
  const btn = document.getElementById('volver-arriba');
  if (window.scrollY > 500) btn.classList.add('visible');
  else btn.classList.remove('visible');
}
window.addEventListener('scroll', actualizarBotonTop);
document.getElementById('volver-arriba').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* ---------- Eventos ---------- */
document.getElementById('abrir-carrito').addEventListener('click', abrirCarrito);
document.getElementById('cerrar-carrito').addEventListener('click', cerrarCarrito);
document.getElementById('fondo-carrito').addEventListener('click', cerrarCarrito);
document.getElementById('boton-confirmar').addEventListener('click', confirmarPedido);
document.getElementById('cerrar-modal').addEventListener('click', cerrarModal);
document.getElementById('btn-cupon').addEventListener('click', aplicarCupon);
document.getElementById('input-cupon').addEventListener('keydown', e => {
  if (e.key === 'Enter') aplicarCupon();
});
document.getElementById('form-checkout').addEventListener('submit', procesarCheckout);
document.getElementById('cerrar-checkout').addEventListener('click', cerrarCheckout);
document.getElementById('modal-checkout').addEventListener('click', e => {
  if (e.target.id === 'modal-checkout') cerrarCheckout();
});

document.getElementById('cerrar-modal-producto').addEventListener('click', cerrarQuickView);
document.getElementById('modal-producto').addEventListener('click', e => {
  if (e.target.id === 'modal-producto') cerrarQuickView();
});

document.getElementById('cerrar-modal-info').addEventListener('click', cerrarModalInfo);
document.getElementById('modal-info').addEventListener('click', e => {
  if (e.target.id === 'modal-info') cerrarModalInfo();
});

document.querySelectorAll('[data-modal]').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    abrirModalInfo(a.dataset.modal);
  });
});

function abrirFavoritos() {
  cerrarCarrito();
  renderizarFavoritos();
  document.getElementById('panel-favoritos').classList.add('abierto');
  document.getElementById('fondo-favoritos').classList.add('visible');
}

function cerrarFavoritos() {
  document.getElementById('panel-favoritos').classList.remove('abierto');
  document.getElementById('fondo-favoritos').classList.remove('visible');
}

function renderizarFavoritos() {
  const lista = document.getElementById('lista-favoritos');
  const productosFav = PRODUCTOS.filter(p => favoritos.includes(p.id));

  if (productosFav.length === 0) {
    lista.innerHTML = '<li style="color: var(--muted);">No tienes favoritos todavía.</li>';
    return;
  }

  lista.innerHTML = productosFav.map(p => `
    <li>
      <div class="fav-item">
        <img src="${p.imagen}" alt="${p.nombre}">
        <div class="fav-item-info">
          <strong>${p.nombre}</strong>
          <span>${formatearPrecio(p.precio)}</span>
        </div>
      </div>
      <div class="fav-acciones">
        <button class="btn-anadir-fav" onclick="anadirAlCarrito(${p.id}, '${p.tallas[0]}')">Añadir</button>
        <button class="btn-quitar-fav" onclick="toggleFavorito(${p.id}); renderizarFavoritos();">Quitar</button>
      </div>
    </li>
  `).join('');
}

document.getElementById('abrir-favoritos').addEventListener('click', abrirFavoritos);
document.getElementById('cerrar-favoritos').addEventListener('click', cerrarFavoritos);
document.getElementById('fondo-favoritos').addEventListener('click', cerrarFavoritos);

document.getElementById('cerrar-popup').addEventListener('click', cerrarPopupPromo);
document.getElementById('popup-promo').addEventListener('click', e => {
  if (e.target.id === 'popup-promo') cerrarPopupPromo();
});

document.getElementById('copiar-codigo').addEventListener('click', async () => {
  const codigo = document.getElementById('codigo-promo').textContent.trim();
  const boton = document.getElementById('copiar-codigo');
  try {
    await navigator.clipboard.writeText(codigo);
    boton.textContent = '¡Copiado!';
  } catch {
    const input = document.createElement('input');
    input.value = codigo;
    document.body.appendChild(input);
    input.select();
    document.execCommand('copy');
    document.body.removeChild(input);
    boton.textContent = '¡Copiado!';
  }
  setTimeout(() => { boton.textContent = 'Copiar'; }, 1600);
});

document.querySelectorAll('.filtro').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filtro').forEach(b => b.classList.remove('activo'));
    btn.classList.add('activo');
    categoriaActiva = btn.dataset.categoria;
    renderizarProductos();
  });
});

document.getElementById('buscador').addEventListener('input', e => {
  textoBusqueda = e.target.value.trim();
  renderizarProductos();
});

document.getElementById('ordenar').addEventListener('change', e => {
  ordenActual = e.target.value;
  renderizarProductos();
});

/* ---------- Animación scroll ventajas ---------- */
const observador = new IntersectionObserver((entradas) => {
  entradas.forEach(entrada => {
    if (entrada.isIntersecting) {
      entrada.target.classList.add('visible');
      observador.unobserve(entrada.target);
    }
  });
}, { threshold: 0.2 });

document.querySelectorAll('.ventaja-fila').forEach(fila => observador.observe(fila));

/* ---------- Newsletter ---------- */
document.getElementById('form-newsletter').addEventListener('submit', e => {
  e.preventDefault();
  const email = document.getElementById('email-newsletter').value.trim();
  if (!email) return;
  mostrarToast('¡Gracias por suscribirte! Revisa tu correo.');
  document.getElementById('form-newsletter').reset();
});

/* ---------- Carrusel de reseñas ---------- */
const track = document.getElementById('resenas-track');
document.getElementById('resenas-prev').addEventListener('click', () => {
  track.scrollBy({ left: -320, behavior: 'smooth' });
});
document.getElementById('resenas-next').addEventListener('click', () => {
  track.scrollBy({ left: 320, behavior: 'smooth' });
});

/* ---------- Modo oscuro ---------- */
function actualizarIconoTema() {
  const icono = document.getElementById('icono-tema');
  const oscuro = document.documentElement.classList.contains('tema-oscuro');
  icono.innerHTML = oscuro
    ? '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'
    : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
}

document.getElementById('btn-tema').addEventListener('click', () => {
  document.documentElement.classList.toggle('tema-oscuro');
  const oscuro = document.documentElement.classList.contains('tema-oscuro');
  localStorage.setItem('kamisetas_tema', oscuro ? 'oscuro' : 'claro');
  actualizarIconoTema();
});

actualizarIconoTema();

/* ---------- Init ---------- */
renderizarProductos();
renderizarCarrito();
actualizarContadorFavoritos();
mostrarPopupPromo();