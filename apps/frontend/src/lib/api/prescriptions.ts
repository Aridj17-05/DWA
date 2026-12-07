import { apiGet, apiPatch, apiPost } from "./client";
import type { PrescriptionCreated, PrescriptionForPatient } from "./types";

export type SubmitPrescriptionInput = {
  phone: string;
  full_name?: string;
  wilaya: string;
  notes?: string;
  /** The photo as a data URL (what FileReader.readAsDataURL gives). JPEG, PNG or WebP, 5 MB at most. */
  image: string;
};

/** POST /prescriptions. Keep the returned id in guest history. */
export function submitPrescription(input: SubmitPrescriptionInput) {
  return apiPost<PrescriptionCreated>("/prescriptions", input);
}

/** GET /prescriptions/:id. The prescription, a photo link that expires after 5 minutes, and every answer. */
export function getPrescription(id: string, phone: string, signal?: AbortSignal) {
  return apiGet<PrescriptionForPatient>(`/prescriptions/${id}`, { phone }, signal);
}

/** PATCH /prescriptions/:id. The patient has what they need. Closing twice is fine. */
export function closePrescription(id: string, phone: string) {
  return apiPatch<PrescriptionCreated>(`/prescriptions/${id}`, { phone, status: "closed" });
}

/** Reads a photo the person picked into the data URL the API expects. */
export function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
