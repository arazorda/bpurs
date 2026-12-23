module Main where

import Prim.Row as Row

runLacks :: Row.Lacks "a" (a :: Int, b :: String) => Int
runLacks = 1

bad :: Int
bad = runLacks
