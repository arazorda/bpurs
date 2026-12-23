module Main where

import DeadLib (liveExport)

entryValue :: String
entryValue = liveExport
