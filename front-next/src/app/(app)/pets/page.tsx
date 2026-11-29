import { Suspense } from "react";
import { PetsList } from "@/features/pets/pets-list";
export default function PetsPage() { return <Suspense><PetsList /></Suspense>; }
