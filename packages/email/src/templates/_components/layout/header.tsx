import { Img } from "react-email";

interface HeaderProps {
  readonly origin: string;
}

export const Header = ({ origin }: HeaderProps) => {
  return (
    <Img
      src={`${origin}/images/email-header.png`}
      alt="Vybe | فايب"
      className="mb-10 rounded-lg"
      width={552}
      height={129}
      style={{ maxWidth: "100%", height: "auto" }}
    />
  );
};
