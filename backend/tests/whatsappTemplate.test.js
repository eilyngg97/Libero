const {
  normalizarTelefonoVenezolano, periodoCaracas, getWhatsAppConfig, buildTemplatePayload, sendTemplate
} = require('../services/whatsappTemplate');
const { ordenarCandidatos, assertTenantPermitido } = require('../services/whatsappReminder');

test.each([
  ['0414 123 4567', '584141234567'],
  ['4141234567', '584141234567'],
  ['+4141234567', null],
  ['+58 (412) 123-4567', '584121234567'],
  ['584261234567', '584261234567'],
  ['+57 311 1234567', null],
  ['0414123456', null],
  ['04141234567 ext 123', null]
])('valida telefono venezolano %s', (entrada, esperado) => {
  expect(normalizarTelefonoVenezolano(entrada)).toBe(esperado);
});

test('mantiene envios desactivados sin autorizacion explicita del entorno', () => {
  expect(() => getWhatsAppConfig({})).toThrow(/desactivados/);
  expect(() => getWhatsAppConfig({ WHATSAPP_SEND_ENABLED: 'true' })).toThrow(/incompleta/);
  expect(() => assertTenantPermitido(' PRUEBAS ')).toThrow(/no esta habilitada/);
});

test('el mes de deduplicacion utiliza el calendario de Caracas', () => {
  expect(periodoCaracas(new Date('2027-01-01T03:59:59Z'))).toBe('2026-12');
  expect(periodoCaracas(new Date('2027-01-01T04:00:00Z'))).toBe('2027-01');
});

test('crea la plantilla con variables nombradas y envia solo al proveedor simulado', async () => {
  const payload = buildTemplatePayload({
    telefono: '04141234567', representante: 'Ana Perez', academia: 'Academia',
    atleta: 'Luis Perez', mes: 2, anio: 2027, urlPortal: 'https://academia.example',
    language: 'es'
  });
  expect(payload).toMatchObject({
    to: '584141234567',
    template: {
      name: 'recordatorio_mensual',
      language: { code: 'es' },
      components: [{ type: 'body', parameters: [
        { type: 'text', parameter_name: 'nombre_representante', text: 'Ana Perez' },
        { type: 'text', parameter_name: 'nombre_academia', text: 'Academia' },
        { type: 'text', parameter_name: 'nombre_atleta', text: 'Luis Perez' },
        { type: 'text', parameter_name: 'mes_mensualidad', text: 'febrero 2027' },
        { type: 'text', parameter_name: 'url_portal', text: 'https://academia.example' }
      ] }]
    }
  });
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true, json: async () => ({ messages: [{ id: 'wamid.test' }] })
  });
  await expect(sendTemplate(payload, {
    apiVersion: 'v22.0', phoneId: '123', token: 'test-token'
  }, fetchMock)).resolves.toBe('wamid.test');
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe('https://graph.facebook.com/v22.0/123/messages');
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(payload);
  expect(() => buildTemplatePayload({
    telefono: '04141234567', representante: 'Ana', academia: 'Club', atleta: 'Luis',
    mes: 2, anio: 2027, urlPortal: 'http://example.test', language: 'es'
  })).toThrow(/HTTPS/);
});

test('rechazo o respuesta incompleta de Meta no se confunden con aceptacion', async () => {
  const config = { apiVersion: 'v22.0', phoneId: '123', token: 'test-token' };
  await expect(sendTemplate({}, config, async () => ({
    ok: false, status: 400, json: async () => ({ error: { code: 131047 } })
  }))).rejects.toMatchObject({ metaCode: 131047, isDefinitive: true });
  await expect(sendTemplate({}, config, async () => ({
    ok: false, status: 500, json: async () => ({ error: { code: 131047 } })
  }))).rejects.toMatchObject({ isDefinitive: false });
  await expect(sendTemplate({}, config, async () => ({
    ok: true, json: async () => ({ messages: [] })
  }))).rejects.toThrow(/identificador/);
});

test('elige una mensualidad por representante, la mas antigua segun fecha personalizada', () => {
  const representante = {
    _id: 'rep', telefono: '04141234567',
    notificaciones_whatsapp: { autorizado: true, telefono: '584141234567' }
  };
  const cuota = (id, dia, estado = 'Pendiente', rep = representante) => ({
    _id: id, mes: 1, anio: 2027, estatus: estado, fecha_vencimiento: new Date('2027-01-25T00:00:00Z'),
    id_alumno: { _id: `alumno-${id}`, dia_limite_personalizado: dia, representante: rep }
  });

  const sinConsentimiento = { ...representante, _id: 'otro', notificaciones_whatsapp: { autorizado: false } };
  const result = ordenarCandidatos([
    cuota('b', 20), cuota('a', 5, 'Insolvente'), cuota('c', 1, 'Pagado'),
    cuota('d', 1, 'Pendiente', sinConsentimiento)
  ]);
  expect(result.map((item) => item.mensualidad._id)).toEqual(['a']);
});

test('incluye la preferencia por defecto y excluye bajas o telefonos invalidos', () => {
  const cuota = (representante) => ({
    _id: 'cuota', mes: 1, anio: 2027, estatus: 'Pendiente',
    fecha_vencimiento: new Date('2027-01-25T00:00:00Z'),
    id_alumno: { _id: 'alumno', representante: { _id: 'rep', ...representante } }
  });
  expect(ordenarCandidatos([cuota({ telefono: '04141234567' })])).toHaveLength(1);
  expect(ordenarCandidatos([cuota({
    telefono: '04141234567', notificaciones_whatsapp: { autorizado: false }
  })])).toHaveLength(0);
  expect(ordenarCandidatos([cuota({ telefono: '123' })])).toHaveLength(0);
});
