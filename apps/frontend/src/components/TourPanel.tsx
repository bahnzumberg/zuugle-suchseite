import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";

interface TourPanelProps {
  titleId: string;
  title: string;
  icon: ReactNode;
  /** Shown to the right of the title, e.g. an info button. */
  headerAction?: ReactNode;
  /** Shown below the title, inside the header. */
  subheader?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** The tinted card with an icon and title that the tour detail panels share. */
export default function TourPanel({
  titleId,
  title,
  icon,
  headerAction,
  subheader,
  className,
  children,
}: TourPanelProps) {
  return (
    <Box
      component="section"
      aria-labelledby={titleId}
      className={className}
      sx={{
        bgcolor: "rgba(170, 181, 215, 0.25)",
        borderRadius: "12px",
        p: { xs: "10px 8px 8px", sm: "14px 14px 12px" },
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          display: "flex",
          alignItems: subheader ? "flex-start" : "center",
          mx: "2px",
          mb: 1.25,
        }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: "flex", alignItems: "center" }}>
            <Box
              aria-hidden
              sx={{
                display: "flex",
                color: "var(--bzb-akelei)",
                mr: "7px",
                "& svg": { fontSize: 20 },
              }}
            >
              {icon}
            </Box>
            <Typography
              id={titleId}
              component="h2"
              sx={{
                fontSize: 16,
                fontWeight: 700,
                color: "var(--bzb-bahnblau)",
              }}
            >
              {title}
            </Typography>
          </Box>
          {subheader}
        </Box>
        {headerAction}
      </Box>
      {children}
    </Box>
  );
}
