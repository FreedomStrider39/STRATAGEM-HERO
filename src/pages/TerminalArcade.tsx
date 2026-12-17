"use client";

import React from "react";
import { useNavigate } from "react-router-dom";
import FuelRoutingGame from "@/components/terminal/FuelRoutingGame";

/**
 * Terminal Arcade — for now focused on Fuel Routing: the Helldivers
 * "Redirect fuel to new target" terminal minigame. Solo, free play, no
 * account needed. (Block Maze is parked for now.)
 */
const TerminalArcade = () => {
  const navigate = useNavigate();
  return <FuelRoutingGame onExit={() => navigate("/game")} />;
};

export default TerminalArcade;
