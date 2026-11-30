-- Tipo de pago "Devolución": dinero que se le entrega al cliente; siempre en negativo.
alter table public.cobranza_pagos drop constraint cobranza_pagos_tipo_pago_check;
alter table public.cobranza_pagos add constraint cobranza_pagos_tipo_pago_check
  check (tipo_pago = any (array['Apartado'::text, 'Enganche'::text, 'Abono'::text, 'Cotejo'::text, 'Devolución'::text]));
alter table public.cobranza_pagos add constraint cobranza_pagos_devolucion_negativa_check
  check (tipo_pago is distinct from 'Devolución' or monto < 0);
