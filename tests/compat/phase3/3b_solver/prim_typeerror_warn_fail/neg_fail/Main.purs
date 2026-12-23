module Main where

import Prim.TypeError (class Fail, Text)

failVal :: Fail (Text "custom failure message") => Int
failVal = 1

bad :: Int
bad = failVal
