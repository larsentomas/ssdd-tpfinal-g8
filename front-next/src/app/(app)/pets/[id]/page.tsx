"use client";
import { useParams } from "next/navigation";
import { PetDetail } from "@/features/pets/pet-detail";
export default function PetPage() { const { id } = useParams<{ id: string }>(); return <PetDetail petId={id} />; }
