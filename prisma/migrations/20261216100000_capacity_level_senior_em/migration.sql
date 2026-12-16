-- Senior engineering manager: a fifth capacity level (adds an enum value; no data changes).
ALTER TYPE "CapacityLevel" ADD VALUE IF NOT EXISTS 'seniorEngineeringManager';
