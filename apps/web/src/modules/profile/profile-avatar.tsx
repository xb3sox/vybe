import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui-web/avatar";

interface ProfileAvatarProps {
  readonly name: string;
  readonly image: string | null;
  readonly alt: string;
}

/** Large round photo with the first letter as the fallback. */
export const ProfileAvatar = ({ name, image, alt }: ProfileAvatarProps) => (
  <Avatar className="size-20 sm:size-28">
    <AvatarImage src={image ?? undefined} alt={alt} />
    <AvatarFallback className="bg-accent text-accent-foreground font-heading type-h2 font-medium">
      {Array.from(name.trim())[0]?.toUpperCase()}
    </AvatarFallback>
  </Avatar>
);
