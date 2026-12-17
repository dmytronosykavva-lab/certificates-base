export interface FileEntry {
  id: string;
  fileName: string;
  title: string;
  year: string;
  date: string;
  filePath: string;
}

export type DocumentType = 'certificate' | 'internship' | 'acknowledgement' | 'other';

export interface CertificateRecord {
  id: string;
  documentType: DocumentType;
  registrationNumber: string;
  rawRegistrationNumber: string;
  issueDate: string;
  period: string;
  year: string;
  fullName: string;
  programTitle: string;
  department: string;
  facultyGroup: string;
  targetAudience?: string;
  hours: number | null;
  ects: number | null;
  volumeDisplay: string;
  deliveryForm?: string;
  signedBy: string;
  notes?: string;
}
