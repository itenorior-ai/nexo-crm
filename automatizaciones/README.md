# Automatizaciones n8n de Nexo CRM

Tres flujos listos para importar. **Están definidos, no activados:** no se han ejecutado en ninguna instancia de n8n.

| Archivo | Cuándo corre | Qué hace |
|---|---|---|
| `nexo-w1-clasificador.json` | Cada mensaje nuevo que avisa el CRM | Si es de un cliente: lo clasifica, guarda la categoría y, si es Queja o Urgencia, pasa la conversación a modo humano |
| `nexo-w2-atencion-inteligente.json` | Llamada manual o desde otro flujo | Según el modo de la conversación: autónomo registra un acuse de recibo, copiloto lo deja como borrador, humano la deriva |
| `nexo-w3-seguimiento.json` | Todos los días a las 9:00 | Crea una tarea por cada oportunidad abierta que no tenga un seguimiento pendiente |

## Cómo importarlos

1. En n8n: **Workflows → ⋯ → Import from File** y elige el archivo.
2. Crea dos credenciales de tipo **Header Auth**:
   - `Nexo CRM API`: Name `x-api-key`, Value = tu `CRM_API_KEY` (está en `.env.local`).
   - `Secreto del CRM`: Name `x-webhook-secret`, Value = una contraseña larga que tú inventes.
3. Abre cada nodo marcado en rojo y selecciona su credencial.
4. Activa el flujo.

## Conectar el CRM con W1

1. En W1 abre el nodo **Webhook** y copia la *Production URL*.
2. En el CRM: **Automatización**, pega la URL y el mismo secreto de `Secreto del CRM`, marca *Activado* y guarda.

## Probar

W1:

```bash
curl -X POST 'URL_DE_W1' -H 'x-webhook-secret: TU_SECRETO' -H 'Content-Type: application/json' -d '{"tabla":"mensajes","registro":{"autor":"contacto","contenido":"Es urgente","conversacion_id":"ID_CONVERSACION"}}'
```

W2:

```bash
curl -X POST 'URL_DE_W2' -H 'x-webhook-secret: TU_SECRETO' -H 'Content-Type: application/json' -d '{"conversacionId":"ID_CONVERSACION"}'
```

## Dos decisiones de seguridad

- **W2 no contesta Telegram:** eso ya lo hace el webhook de Telegram en modo autónomo; duplicaría respuestas. En otros canales el mensaje queda registrado en el CRM, pero todavía no se entrega al cliente.
- **W2 no usa el chatbot interno:** el chatbot puede ver datos de todos los clientes, así que sus respuestas nunca deben enviarse a un cliente.
