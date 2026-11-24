import { z } from 'zod';

/** Ball window → Main. */
export const floatingBallActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('drop'), paths: z.array(z.string().min(1).max(4096)).min(1).max(1_000) }),
  z.strictObject({ kind: z.literal('drop-invalid') }),
  z.strictObject({ kind: z.literal('double-click') }),
  z.strictObject({ kind: z.literal('menu') }),
  z.strictObject({ kind: z.literal('drag-start') }),
  z.strictObject({ kind: z.literal('drag-move'), dx: z.number().finite(), dy: z.number().finite() }),
  z.strictObject({ kind: z.literal('drag-end') }),
]);
export type FloatingBallAction = z.infer<typeof floatingBallActionSchema>;

export type FloatingBallFeedbackState = 'busy' | 'ok' | 'attention' | 'error';
/** Main → ball window. */
export type FloatingBallFeedback = { state: FloatingBallFeedbackState; message: string; count?: number };

/** Main → main renderer. Paths stay in the preload; the renderer sees only the request. */
export type FloatingBallImportRequest = { requestId: string; kind: 'drop' | 'clipboard'; count: number };

/** Main renderer → Main. `attention`: the import waits for a decision in the main window. */
export const floatingBallImportResultSchema = z.strictObject({
  requestId: z.string().min(1).max(100),
  status: z.enum(['ok', 'attention', 'error']),
  message: z.string().max(500),
  count: z.number().int().nonnegative().optional(),
});
export type FloatingBallImportResult = z.infer<typeof floatingBallImportResultSchema>;
