module ReExport
  ( module Lib
  , module Foreign
  , reExportedJust
  ) where

import Lib (Age(..), Either(..), Maybe(..), Pair(..), describeMaybe, mkAge, mkJust, mkNothing, mkPair, unwrapAge)
import Foreign (foreignTag)

reExportedJust :: Maybe Int
reExportedJust = Just 77
