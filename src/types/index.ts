export interface FileEntry {
  id: string;
  fileName: string;
  title: string;
  year: string;
  date: string;
  filePath: string;
}

export type RegistryCategory = 'qualification' | 'general';

export type DocumentType = 'certificate' | 'internship' | 'acknowledgement';

export type RegistryFilterMode = 'all' | 'qualification';

export interface CertificateRecord {
  id: string;
  registryCategory: 'qualification';
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber: string;
  issueDate: string;
  period: string;
  year: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup: 'ННІ філософії, культурології, політології' | 'Факультет РБЕКС';
  targetAudience?: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm?: string;
  signedBy: string;
  notes?: string;
}
