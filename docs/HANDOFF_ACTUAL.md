# Handoff actual — ERP Movida, Movida HQ y Agentes Autónomos

Documento de continuidad para retomar el proyecto sin perder contexto en una sesión nueva.

- **Última actualización:** 2026-12-17
- **Rama activa:** `dev` (sincronizada con `main` y desplegada en Vercel Producción `https://erp-movida.vercel.app`)
- **Último commit funcional en producción:** `ddc394c`
- **Base de datos:** Supabase PostgreSQL (Transaction Pooler puerto `6543` en `src/lib/prisma.ts`, sin `EMAXCONNSESSION`)
- **Nota de seguridad:** Nunca guardar tokens, llaves API ni contraseñas en este archivo ni en logs.

---

## 1. Todo lo que YA está en producción y verificado

### A. Agente de Finanzas por WhatsApp (`+52 33 2164 8232` · **Movidatci finanzas**)
- **Meta Cloud API 100% en producción:**
  - App Meta: `Movida ERP` (`1437494861112257`, **Publicada**, campo `messages` suscrito).
  - WABA Producción: `Movidatci finanzas` (`2100935273942617`, suscrita a `Movida ERP`).
  - Número oficial conectado: **`+52 33 2164 8232`** (`Phone Number ID: 1569795459548952`, `CONNECTED`, `VERIFIED`, `CLOUD_API`).
  - **Token permanente:** System User `Agente Finanzas ERP` (`type: SYSTEM_USER`, `expires_at: 0`, **no caduca**), guardado en `/configuracion → Integraciones → WhatsApp Buzón IA`.
  - Webhook: `https://erp-movida.vercel.app/api/webhooks/whatsapp` (soporta imágenes con GPT-4o-mini Vision, PDFs y texto; normaliza números mexicanos `521→52`; deduplica por `waMessageId`; bloqueo atómico `FOR UPDATE` en `src/lib/gastosAgent.ts` para ráfagas simultáneas).
- **Conciliación Inteligente en `/contable` (`AgenteGastosWhatsAppView.tsx` + `gastosAgent.ts`):**
  - **Toggle editable `INGRESO` ↔ `EGRESO`** dentro del modal antes de conciliar.
  - **Fecha a reportar** editable + **Tipo de cambio dinámico (USD → MXN)** (recuerda última tasa en `localStorage`; suma en MXN en el libro global conservando `monto_usd` como referencia; se activa tanto para recibos USD como para Facturas `USA · USD`).
  - **3 modos de conciliación:** **`Factura CXC`** (agrupada y filtrable por `USA · USD`, `CFDI Con Sello`, `Sin Sello MX` y `Prefactura`, con folios limpios), **`Vincular CXP`** y **`Movimiento Directo`**.
  - **Liquidación inteligente con retención / comisión de pasarela (`PayPal`, `Stripe`, `Mercado Pago`, `SPEI`, `Zelle`):** disponible tanto en `/contable` como en `/crm/facturacion → Registrar Pago` (`src/app/actions/pagos.ts`). Registra ingreso bruto + egreso separado en `Comisiones Bancarias y Pasarelas`, dejando la caja neta exacta y la factura marcada **`PAGADA` al 100%**.

### B. Buzón IMAP Financiero, Aspel CFDI 4.0, Paquete Contador y Facturapi 2027
- **Motor IMAP Financiero (`agente.soporte@movidatci.com`, SiteGround `gvam1133.siteground.biz:993`):**
  - Archivos: `src/lib/fiscal/cfdiParser.ts`, `src/lib/fiscal/storageHelper.ts`, `src/lib/fiscal/imapFinanceSync.ts`.
  - **Emisor fiscal de Movida reconocido:** `DESTILOMX` (`RFC: DES170116QX1`) y `MOVIDA`.
  - **Facturas Emitidas Aspel (PDF + XML):** parsea determinísticamente CFDI 4.0, sube PDF/XML a Supabase Storage (`documentos-fiscales`), hace match con prefacturas/CXC existentes (o crea CXC nueva) y usa despacho dual (si el cliente no iba en `To:`, crea aprobación en Sala de Socios sin duplicar envíos si iba en CC).
  - **Proveedores Nacionales MX (CFDI recibido):** archiva PDF/XML y etiqueta `NACIONAL_CFDI` con RFC, UUID, Subtotal e IVA.
  - **Proveedores Internacionales / Suscripciones (`OpenAI`, `Claude`, `Vercel`, `Supabase`, `OVH`, `Hosting`, etc.) + Mercado Pago:** extrae datos con IA y fusiona alertas de cobro de **Mercado Pago (MXN)** con recibos **USD** en ventana de 48 h para obtener monto MXN y tipo de cambio real.
  - **Detector de verificación Gmail:** ya capturó el enlace de confirmación de reenvío desde `agenciamovidatci@gmail.com` (visible en el banner azul de `/contable` al pulsar `Sincronizar Correo IMAP`).
- **Paquete Mensual para el Contador (`.xlsx`):**
  - Endpoint `/api/contable/paquete-contador?mes=YYYY-MM` + selector de mes en `/contable`: genera Excel de 5 hojas (`Resumen_Contador`, `Emitidas_CXC`, `Nacionales_CFDI_MX`, `Internacionales_SaaS`, `Libro_Movimientos`) con links a PDFs y XMLs.
- **Facturapi CFDI 4.0 listo para enero 2027:**
  - Modal de llaves ya disponible en `/configuracion → Integraciones → Facturapi (CFDI)`.
  - `timbrarFacturaCFDI` en `src/app/(dashboard)/crm/facturacion/actions.ts` actualizado con `tax_included: false` (`+16% IVA` correcto), unidad `E48`, descarga y guardado de binarios PDF + XML en Supabase Storage, y envío por correo.

### C. Facturas Recurrentes Automáticas (`/crm/facturacion`)
- Columnas agregadas en Supabase (`Factura`: `es_recurrente`, `recurrencia_activa`, `recurrencia_frecuencia`, `recurrencia_dia_mes`, `recurrencia_duracion`, `recurrencia_total_ciclos`, `recurrencia_ciclos_generados`, `recurrencia_fecha_fin`, `recurrencia_ultima_generacion`, `factura_origen_id`; `PagoParcial`: `monto_neto`, `comision`, `fuente_pago`).
- Motor: `src/lib/fiscal/recurringInvoices.ts` (corre diario 9:00 AM CDMX en `/api/cron/movida-hq` y manual con botón `Recurrentes` en `/crm/facturacion`).
- Botón `↻` en cada fila de `/crm/facturacion` para activar/desactivar recurrencia (Mensual, Quincenal, Trimestral, Anual; día 1–31 con atajos `1 / 15 / 30`; duración infinita, 3/6/12 meses o fecha fin).

### D. Movida HQ — Oficina Virtual 3D de Agentes Autónomos (`/oficina-virtual`)
- **UI 3D Isométrica en React** (`src/app/(dashboard)/oficina-virtual/MovidaHQClient.tsx`, `movida-hq.css`, `actions.ts`, `page.tsx`), con RBAC nativo (`oficina-virtual` en `src/lib/rbac.ts` → configurable por rol `ver / crear / editar` en `/configuracion → Roles y Permisos`).
- Mockup estático anterior archivado en `docs/mockups/oficina-virtual-demo.html` (ya no expone ruta pública sin auth).
- **Tablas nuevas en Supabase:** `AgentConfig`, `AgentActivityLog`, `AgentApproval`.
- **7/10 Agentes en producción real (`REAL`):**
  1. `Movida Core` (Orquestador central + Cron diario `/api/cron/movida-hq` 9:00 AM CDMX)
  2. `Soporte LexLatin` (Jira `MDS` + IMAP multi-equipo + escritura Jira)
  3. `Agente Finanzas WA` (WhatsApp `+52 33 2164 8232` + IMAP suscripciones + Paquete Contador)
  4. `Agente Facturación` (Aspel CFDI IMAP + Facturas Recurrentes + Facturapi 4.0)
  5. `Agente PM` (`src/lib/hq/pmAgent.ts` — vigila proyectos, sprints, hitos y tareas vencidas/48 h)
  6. `Agente Cobranza` (`src/lib/hq/cobranzaAgent.ts` — CXC preventiva/vencida con regla máx. 1 recordatorio cada 5 días y aprobación en Sala de Socios)
  7. `Comercial & Marketing` (`src/lib/hq/comercialMarketingAgent.ts` — calificación de leads fríos + Estudio Generador de Contenido IA: Pack Semanal, LinkedIn, Meta Ads, Reel 45 s, Blog)

### E. Skill Global Reutilizable Creado
- **`movida-whatsapp-ai-agent`** guardado en `/Users/jonathanpalacios/Documents/Proyectos-AI/Movida-Factory/.agents/skills/movida-whatsapp-ai-agent/` (activo globalmente en todos los proyectos vía `~/.gemini/config/skills.json`, con blueprints para clientes como la escuela de francés: leads Meta Ads + validación de comprobantes de pago).

---

## 2. Pendientes exactos para retomar al regresar

1. **Confirmar reenvío de Gmail (`agenciamovidatci@gmail.com` → `agente.soporte@movidatci.com`):**
   - En `/contable` (pestaña Agente IA), pulsar **`Confirmar enlace Gmail`** en el banner azul y crear el filtro en Gmail con:
     `factura OR CFDI OR receipt OR invoice OR pagaste OR OpenAI OR Anthropic OR Claude OR Vercel OR Supabase OR OVH OR SiteGround OR "Mercado Pago"` → Reenviar a `agente.soporte@movidatci.com`.
2. **Re-sincronizar Cote France (Aspel CFDI `DESTILOMX`):**
   - Pulsar **`Sincronizar Correo IMAP`** en `/contable` para que el XML de `$5,800` (`DES170116QX1`) ya se vincule como Factura Emitida CFDI sobre `PRE-6317 · CoteFrance` con su PDF + XML en `/crm/facturacion`.
3. **Activar recurrencias en `/crm/facturacion → Facturas MX`:**
   - Botón `↻` en `MX-20261205` (`$12,000` Redes Sociales) → Mensual · Día **15** · Infinita.
   - Botón `↻` en `MX-20261110` (`$5,000` Google Ads) → Mensual · Día **30** · Infinita.
   - Botón `↻` en `PRE-6317` (`CoteFrance · $5,000 + IVA`) → Mensual · Día **30** · Infinita.
4. **Activar Facturapi para enero 2027:**
   - Pegar Test Key y Live Key en `/configuracion → Integraciones → Facturapi (CFDI)` y hacer una prueba de timbrado con las claves SAT reales del XML de Cote France.
5. **Próximos agentes / mejoras opcionales en roadmap:**
   - Supervisor automático Jira cada 15 min (`A10`) + detector de duplicados Jira (`A12`).
   - Enrutador multi-área sobre WhatsApp `+52 33 2164 8232` (`A01`).
   - Hacer `git commit` / `push` de los 3 skills nuevos en el repo `Movida-Factory`.

---

## 3. Commits recientes de esta sesión

| Commit | Cambio |
|---|---|
| `0ff0dee` | Fecha a reportar y tipo de cambio USD → MXN al conciliar WhatsApp |
| `44902cf` | Bloqueo atómico `FOR UPDATE` para ráfagas simultáneas de WhatsApp |
| `073661e` | Supabase Transaction Pooler (`6543`) + pool serverless `max: 3` (fix `EMAXCONNSESSION`) |
| `43c68df` | Movida HQ oficina virtual 3D con RBAC, Agente PM, Cobranza CXC y Comercial/Marketing |
| `5a75328` | Buzón IMAP CFDI 4.0 Aspel/suscripciones, cruce CXC WhatsApp, Paquete Contador XLSX y Facturapi 2027 |
| `4e539c1` | Toggle editable INGRESO/EGRESO, selector CXC agrupado por tipo y emisor fiscal `DESTILOMX` (`DES170116QX1`) |
| `ddc394c` | Facturas recurrentes automáticas y liquidación CXC con comisión PayPal/pasarela |
