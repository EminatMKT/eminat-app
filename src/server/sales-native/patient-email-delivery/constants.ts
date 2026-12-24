import type { PatientEmailKind } from './types'

export const SUBJECTS: Record<PatientEmailKind, string> = {
  verification: 'Confirma tu cuenta de Corazón Salud',
  welcome: '¡Bienvenido a Corazón Salud!',
  invoice: 'Tu pago de Corazón Salud está disponible',
  activation: 'Tu membresía Corazón Salud ya está activa',
  recovery: 'Restablece tu contraseña de Corazón Salud',
}
