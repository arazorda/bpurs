module Main where

import Lib (Age(..), Maybe(..), Pair(..), mkJust, mkNothing)
import ReExport (reExportedJust)
import ReExport as RE
import Foreign (foreignAdd)

returnedNothing :: Maybe Int
returnedNothing = mkNothing

returnedJust :: Maybe Int
returnedJust = mkJust 42

returnedPair :: Pair String Int
returnedPair = Pair "key" 99

age42 :: Age
age42 = Age 42

sumFromForeign :: Int
sumFromForeign = foreignAdd 20 22

nestedJust :: Maybe (Maybe Int)
nestedJust = Just Nothing

fromReExport :: Maybe Int
fromReExport = reExportedJust

tagFromReExport :: String
tagFromReExport = RE.foreignTag
