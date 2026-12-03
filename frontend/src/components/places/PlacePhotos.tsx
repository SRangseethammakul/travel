"use client";

import { PhotoGallery } from "@/components/photos/PhotoGallery";
import { deletePlacePhotoAction, uploadPlacePhotoAction } from "@/lib/api/place-photo-actions";
import type { ID, Member, PlacePhoto } from "@/lib/api/types";
import { canAddPlacePhoto, canDeletePlacePhoto } from "@/lib/permissions";

interface PlacePhotosProps {
  tripId: ID;
  placeId: ID;
  placeName: string;
  photos: PlacePhoto[];
  me: Pick<Member, "id" | "role">;
  className?: string;
}

/** Photos of a Place: add (owner / editor), delete (owner / the uploader). */
export function PlacePhotos({ tripId, placeId, placeName, photos, me, className }: PlacePhotosProps) {
  return (
    <PhotoGallery
      subject={placeName}
      noun="สถานที่นี้"
      photos={photos}
      canAdd={canAddPlacePhoto(me)}
      canDelete={(p) => canDeletePlacePhoto(me, p)}
      upload={(form) => uploadPlacePhotoAction(tripId, placeId, form)}
      remove={(photoId) => deletePlacePhotoAction(tripId, placeId, photoId)}
      emptyHint="ยังไม่มีรูป เพิ่มรูปของสถานที่นี้ให้เพื่อนร่วมทริปดู"
      {...(className ? { className } : {})}
    />
  );
}
