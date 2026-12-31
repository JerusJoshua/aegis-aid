export type EmergencyCategoryId =
  | 'cardiac_arrest'
  | 'severe_bleeding'
  | 'choking'
  | 'burns'
  | 'road_trauma'
  | 'unconscious_breathing'
  | 'fracture'
  | 'anaphylaxis';

export interface ProtocolStep {
  id: string;
  title: string;
  instruction: string;
  whyItMatters: string;
  warning?: string;
  checklist: string[];
  durationSeconds?: number;
  hasMetronome?: boolean;
}

export interface EmergencyProtocol {
  id: EmergencyCategoryId;
  title: string;
  shortTitle: string;
  severity: 'critical' | 'urgent';
  summary: string;
  emergencyNumberNote: string;
  estimatedPrepLabel: string;
  illustrationUrl?: string;
  diagramType?: 'recovery' | 'trauma' | 'fracture' | 'anaphylaxis';
  redFlags: string[];
  steps: ProtocolStep[];
}

export interface TriageStepAssessment {
  severity: 'critical' | 'urgent' | 'moderate';
  headline: string;
  callEmergencyNow: boolean;
  immediateAction: string;
  recommendedProtocolId: EmergencyCategoryId;
  adaptedSteps: Array<{
    title: string;
    instruction: string;
    warning?: string;
  }>;
  doNotDo: string[];
  questionsForRescuer: string[];
  summaryForMedics: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  imagePreview?: string;
}

export interface UserLocation {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  address?: string;
  source: 'gps' | 'manual' | 'approximate';
  updatedAt: string;
}

export interface HospitalResult {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  distanceMeters?: number;
  durationMillis?: number;
  businessStatus?: string;
  googleMapsUri?: string;
  phone?: string;
  openNow?: boolean;
}

export type TimelineEventCategory =
  | 'protocol'
  | 'action'
  | 'intervention'
  | 'ems'
  | 'cpr'
  | 'hospital'
  | 'note';

export interface TimelineEvent {
  id: string;
  timestamp: string;
  elapsedSeconds: number;
  category: TimelineEventCategory;
  message: string;
}

export interface PostIncidentChecklistItem {
  id: string;
  checked: boolean;
  checkedAt?: string;
}

export interface EmergencyContact {
  name: string;
  relation: string;
  phone: string;
}

export interface MedicalIdProfile {
  id: string;
  fullName: string;
  relationLabel: string;
  birthYear?: string;
  bloodType: string;
  allergies: string;
  conditions: string;
  medications: string;
  organDonor: boolean;
  preferredHospital: string;
  notes: string;
  contacts: EmergencyContact[];
  updatedAt: string;
}

export interface PinnedAed {
  id: string;
  label: string;
  accessNote: string;
  lat?: number;
  lng?: number;
  address?: string;
  createdAt: string;
}

export interface DispatchPacket {
  id: string;
  createdAt: string;
  emergencyType: string;
  severity: 'critical' | 'urgent' | 'moderate';
  location: UserLocation;
  targetHospital?: {
    id: string;
    name: string;
    address: string;
    phone?: string;
    distanceMeters?: number;
    durationMillis?: number;
  };
  patientSummary: string;
  completedSteps: string[];
  elapsedSeconds: number;
  rescuerNotes: string;
  status: 'prepared' | 'logged';
  channelNote: string;
  shareableText: string;
  timeline?: TimelineEvent[];
  postChecklist?: Record<string, PostIncidentChecklistItem>;
}

